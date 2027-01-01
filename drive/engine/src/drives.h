// Several drives in one account: docs/DRIVES.md. Every other drive has a key of its own, kept in the locked record
// of the account, and everything else of it (places, shared links) lies beside that key.
#pragma once
#include "account.h"
#include "names.h"

namespace ms {
/// `data.drives` of an account, opened: { v, list: [{ id, vk, at, name, color, icon, aside?, leaving?, data }], gone: [[id, time]] }.
json unpackDrives(const json& data);
/// Puts a list back into the data of an account. Every sign-in lies outside of the list, each only once.
void packDrives(json& data, const json& drives);
json* driveIn(json& drives, const std::string& id);

/// The account that a drive belongs to. Any thread may ask.
struct Outer {
  std::function<json()> data;                                     // what the record holds, opened
  std::function<void(const std::function<json(json)>&)> change;  // runs again when another device was first
  std::function<void(bool now)> refresh;                          // without `now` a fresh answer of a moment ago does
  std::function<json()> copy;                                     // the copy of the record for a storage place
};
/// One drive of an account, seen as an account of its own, so everything that works with one works with the other.
Account driveAccount(const Outer& outer, const std::string& id, const std::string& email);
HostPtr driveHost(const Outer& outer, const std::string& id);
}  // namespace ms
