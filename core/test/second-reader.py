"""Reads vectors.json by following docs/VAULT-FORMAT.md, without any code of this project.

Needs PyNaCl. Run: python3 core/test/second-reader.py
"""
import base64, json, struct, sys, unicodedata, zlib
from pathlib import Path
from nacl import pwhash
from nacl.bindings import crypto_aead_xchacha20poly1305_ietf_decrypt as unlock
from nacl.hash import blake2b
from nacl.encoding import RawEncoder

v = json.loads(Path(__file__).with_name("vectors.json").read_text())
FRAME, TAG, HEAD = 262144, 16, 24


def un64(s): return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
def b64(b): return base64.urlsafe_b64encode(b).decode().rstrip("=")
def h(n, key, data): return blake2b(data, digest_size=n, key=key, encoder=RawEncoder)
def inflate(b): return zlib.decompress(b, -15)


def password_keys(password, kdf):
    out = pwhash.argon2id.kdf(64, unicodedata.normalize("NFKC", password).encode(), un64(kdf["salt"]), kdf["ops"], kdf["mem"])
    return out[:32], b64(out[32:])


def recovery_keys(sheet):
    letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    n = 0
    for c in sheet.replace(" ", ""): n = n << 5 | letters.index(c)
    r = n.to_bytes(20, "big")
    return h(32, b"", b"ms1 recovery" + r), b64(h(32, b"", b"ms1 recovery proof" + r))


def open_slot(kind, record, key):
    b = un64(record["slots"][kind])
    return unlock(b[24:], f"ms1 slot {kind} {record['vault']}".encode(), b[:24], key)


def open_data(record, vk):
    b = un64(record["data"])
    return json.loads(unlock(b[24:], f"ms1 record {record['vault']} {record['rev']}".encode(), b[:24], h(32, vk, b"ms1 record")))


def open_object(vk, name, b):
    assert b[:8] == b"MSV1\x01\0\0\0"
    key, salt, body = h(32, h(32, vk, b"ms1 objects"), name.encode()), b[8:24], b[HEAD:]
    frames = [body[i:i + FRAME + TAG] for i in range(0, len(body), FRAME + TAG)]
    plain = b"".join(unlock(f, b"\1" if i == len(frames) - 1 else b"\0", salt + struct.pack("<Q", i), key) for i, f in enumerate(frames))
    assert len(plain) in [2 ** n for n in (16, 18, 20, 22, 24, 26)]
    n = struct.unpack("<Q", plain[:8])[0]
    assert not any(plain[8 + n:])
    return plain[8:8 + n]


salt = h(16, b"", b"ms1 salt\0" + unicodedata.normalize("NFKC", v["email"]).strip().lower().encode())
assert salt == un64(v["record"]["kdf"]["salt"])
k, proof = password_keys(v["password"], v["record"]["kdf"])
assert proof == v["proof"]
vk = open_slot("password", v["record"], k)
assert vk == un64(v["vk"])
rk, rproof = recovery_keys(v["recovery"])
assert rproof == v["recoveryProof"] and open_slot("recovery", v["record"], rk) == vk
assert open_data(v["record"], vk)["places"][0]["token"] == "example"
assert "password" not in v["publicRecord"]["slots"] and open_slot("recovery", v["publicRecord"], rk) == vk
assert "token" not in open_data(v["publicRecord"], vk)["places"][0]

objects = {n: base64.b64decode(b) for n, b in v["objects"].items()}
ops = []
for n in objects:
    if n[0] == "l":
        d = json.loads(inflate(open_object(vk, n, objects[n])))
        assert d["v"] == 1
        ops += d["ops"]
nodes, chunks, vers = {}, {}, {}
for o in ops:
    if o["o"] == "set":
        old = nodes.setdefault(o["n"], {}).get(o["f"])
        if old is None or o["t"] > old[1]: nodes[o["n"]][o["f"]] = (o["x"], o["t"])
    elif o["o"] == "ver": vers[o["id"]] = o
    elif o["o"] == "pack":
        for c in o["c"]: chunks[c[0]] = (o["p"], *c[1:])


def path(n):
    f = nodes[n]
    up = f.get("parent", ("root",))[0]
    return ("" if up == "root" else path(up) + "/") + f["name"][0]


found = {}
for n, f in nodes.items():
    if f["kind"][0] != "file": continue
    out = b""
    for c in vers[f["cur"][0]]["c"]:
        p, off, stored, plain, z = chunks[c]
        b = open_object(vk, p, objects[p])[off:off + stored]
        b = inflate(b) if z else b
        assert len(b) == plain and b64(h(16, h(32, vk, b"ms1 chunks"), b)) == c
        out += b
    found[path(n)] = out
want = {k: x["text"].encode() if "text" in x else un64(x["b64"]) for k, x in v["files"].items()}
assert found == want, (list(found), list(want))
print(f"A second program read the vault: {len(objects)} objects, {len(found)} files, both ways in.")
sys.exit(0)
