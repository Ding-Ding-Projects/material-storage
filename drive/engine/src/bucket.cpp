#include "places.h"
#include <ctime>
#include <regex>
#include <set>
#include <sodium.h>

namespace ms {
json providerDetails(const std::string& kind, const json& input) {
  auto field = [&](const char* k) {
    return input.contains(k) && input[k].is_string() ? trim(input[k].get<std::string>()) : std::string();
  };
  auto repo = lower(field("repo")), user = field("user"), token = field("token");
  if (repo.empty()) repo = "material-storage-files";
  if (repo.size() > 200 || !std::regex_match(repo, std::regex("[a-z0-9]+([._-]+[a-z0-9]+)*")))
    throw Fault("repo", "Use letters, digits, dots and dashes in the name.");
  json p{{"kind", kind}, {"repo", repo}, {"token", token}};
  if (kind == "quay") {
    user = lower(user);
    if (!std::regex_match(user, std::regex("[a-z0-9_.-]{2,255}\\+[a-z0-9_-]{2,255}")))
      throw Fault("sign-in", "Use the robot account name in the form name+robot.");
  } else {
    if (!std::regex_match(user, std::regex("[a-zA-Z0-9_.-]{2,96}")) || user.find("..") != std::string::npos)
      throw Fault("sign-in", "Check your Hugging Face user name.");
    auto key = field("key");
    if (!std::regex_match(key, std::regex("[A-Za-z0-9_-]{1,256}"))) throw Fault("sign-in", "Check the access key ID.");
    p["key"] = key;
  }
  if (token.empty()) throw Fault("sign-in", "Fill in all sign-in fields.");
  p["user"] = user;
  p["id"] = kind + " " + lower(user.substr(0, user.find('+'))) + "/" + repo;
  return p;
}

namespace {
Bytes mac(const Bytes& key, const std::string& text) {
  crypto_auth_hmacsha256_state state;
  crypto_auth_hmacsha256_init(&state, key.data(), key.size());
  crypto_auth_hmacsha256_update(&state, view(text).data(), text.size());
  Bytes result(crypto_auth_hmacsha256_BYTES);
  crypto_auth_hmacsha256_final(&state, result.data());
  return result;
}

std::string element(std::string_view xml, const std::string& tag) {
  auto begin = xml.find("<" + tag + ">");
  if (begin == xml.npos) return {};
  begin += tag.size() + 2;
  auto end = xml.find("</" + tag + ">", begin);
  if (end == xml.npos) throw damaged();
  return std::string(xml.substr(begin, end - begin));
}

struct Bucket : Place {
  std::string user, repo, key, token, base, site;
  Talker t;
  Bucket(Http& h, const json& p, const json& cfg)
      : user(p.at("user")), repo(p.at("repo")), key(p.at("key")), token(p.at("token")),
        base(cfg.value("base", "https://" + lower(user) + ".s3.hf.co")),
        site(cfg.value("site", "https://huggingface.co")), t(h, "Hugging Face", cfg.value("gap", 100)) {
    kind = "huggingface";
    id = p.at("id");
    extra = last = true;
  }
  Response call(std::string method, std::string object, const Stop* stop, std::string query = {},
                const Bytes* body = nullptr, std::string range = {}) {
    Request r;
    r.method = method;
    r.seconds = 1800;
    if (body) { r.body = *body; r.hasBody = true; }
    const auto path = "/" + repo + (object.empty() ? "" : "/" + object);
    r.url = base + path + (query.empty() ? "" : "?" + query);
    auto host = base.substr(base.find("://") + 3);
    auto now = std::time(nullptr);
    std::tm utc{};
#ifdef _WIN32
    gmtime_s(&utc, &now);
#else
    gmtime_r(&now, &utc);
#endif
    char buf[20];
    std::strftime(buf, sizeof(buf), "%Y%m%dT%H%M%SZ", &utc);
    std::string stamp(buf), day = stamp.substr(0, 8), scope = day + "/us-east-1/s3/aws4_request";
    auto digest = hex(view(sha256(view(r.body))));
    std::string names = "host;x-amz-content-sha256;x-amz-date";
    auto canonical = method + "\n" + path + "\n" + query + "\nhost:" + host +
      "\nx-amz-content-sha256:" + digest + "\nx-amz-date:" + stamp + "\n\n" + names + "\n" + digest;
    auto sign = "AWS4-HMAC-SHA256\n" + stamp + "\n" + scope + "\n" + hex(view(sha256(view(canonical))));
    auto k = mac(bytes("AWS4" + token), day);
    for (auto part : {"us-east-1", "s3", "aws4_request"}) k = mac(k, part);
    r.headers = {{"x-amz-date", stamp}, {"x-amz-content-sha256", digest},
      {"authorization", "AWS4-HMAC-SHA256 Credential=" + key + "/" + scope +
        ", SignedHeaders=" + names + ", Signature=" + hex(view(mac(k, sign)))}};
    if (!range.empty()) r.headers.emplace_back("range", range);
    auto response = t.ask(std::move(r), {404}, stop);
    if (response.status == 404 && (object.empty() || body)) throw Fault("bucket", "Check the bucket name at Hugging Face.");
    return response;
  }
  void check() {
    call("GET", "", nullptr, "list-type=2&max-keys=1");
    Request r;
    r.url = site + "/api/buckets/" + user + "/" + repo;
    if (t.ask(r, {401, 403, 404}).ok()) throw Fault("public", "Make the bucket private at Hugging Face first.");
    auto note = bytes("# Locked files\n\nThis private bucket holds an extra copy of encrypted files from Material Storage.\n");
    call("PUT", "README.md", nullptr, "", &note);
  }
  static std::string part(const std::string& n) {
    if (!isName(n)) throw damaged();
    return "parts/" + n.substr(1, 1) + "/" + n;
  }
  std::map<std::string, uint64_t> list(const Stop* s) override {
    std::map<std::string, uint64_t> out;
    std::set<std::string> seen;
    std::string next;
    do {
      auto q = (next.empty() ? "" : "continuation-token=" + urlPart(next) + "&") +
               std::string("list-type=2&max-keys=1000&prefix=parts%2F");
      auto xml = str(view(call("GET", "", s, q).body));
      if (xml.find("<ListBucketResult") == xml.npos) throw damaged();
      std::string_view rest(xml);
      while (rest.find("<Contents>") != rest.npos) {
        auto item = element(rest, "Contents");
        auto path = element(item, "Key"), n = path.substr(path.rfind('/') + 1);
        if (isName(n) && path == part(n)) out[n] = std::stoull(element(item, "Size"));
        rest.remove_prefix(rest.find("</Contents>") + 11);
      }
      if (element(xml, "IsTruncated") != "true") break;
      next = element(xml, "NextContinuationToken");
      for (auto [from, to] : std::map<std::string, std::string>{{"&lt;", "<"}, {"&gt;", ">"}, {"&quot;", "\""}, {"&apos;", "'"}})
        next = std::regex_replace(next, std::regex(from), to);
      next = std::regex_replace(next, std::regex("&amp;"), "&");
      if (next.empty() || !seen.insert(next).second) throw damaged();
    } while (true);
    return out;
  }
  void put(const std::string& n, const Bytes& b, const Stop* s) override {
    t.pace(s);
    call("PUT", part(n), s, "", &b);
  }
  Bytes get(const std::string& n, uint64_t a, uint64_t b, const Stop* s) override {
    if (a >= b) return {};
    auto range = "bytes=" + std::to_string(a) + "-" + (b == UINT64_MAX ? "" : std::to_string(b - 1));
    auto r = call("GET", part(n), s, "", nullptr, range);
    if (r.status == 404) throw missing();
    if (r.status == 206) return std::move(r.body);
    b = std::min<uint64_t>(b, r.body.size());
    if (a > b) throw damaged();
    return {r.body.begin() + a, r.body.begin() + b};
  }
  bool remove(const std::string& n, const Stop* s) override { call("DELETE", part(n), s); return true; }
  json readRecord(const Stop* s) override {
    auto r = call("GET", "record.json", s);
    if (r.status == 404) return nullptr;
    return parse(str(view(r.body)));
  }
  void writeRecord(const json& record, const Stop* s) override {
    auto b = bytes(record.dump());
    call("PUT", "record.json", s, "", &b);
  }
  int64_t pausedUntil() const override { return t.pausedUntil(); }
};
}  // namespace
PlacePtr hfPlace(Http& h, const json& p, const json& config, bool check) {
  auto b = std::make_shared<Bucket>(h, providerDetails("huggingface", p), config.value("huggingface", json::object()));
  if (check) b->check();
  return b;
}
}  // namespace ms
