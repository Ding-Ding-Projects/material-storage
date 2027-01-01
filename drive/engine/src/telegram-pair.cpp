#include "drive.h"
#include <algorithm>

namespace ms {
json Drive::pairTelegram(const std::string& op, const json& o, const S& s) {
  std::lock_guard lock(s->botLock);
  auto& pending = s->botPair;
  if (op == "place.telegram.stop") { pending = {}; return json::object(); }
  auto active = s->v->places();
  if (std::none_of(active.begin(), active.end(), [](auto& p) { return !p->extra; }))
    throw Fault("extra", "Connect another place first. Telegram only takes an extra copy.");
  auto token = trim(o.value("token", ""));
  if (op == "place.telegram.begin") {
    pending = {};
    pending = vpn_.run(Way::any, 20000, &s->stop, [&] {
      return beginBot(http_, token, pc_.config, &s->stop);
    });
    return {{"username", pending.username}, {"challenge", pending.challenge},
            {"url", "https://t.me/" + pending.username + "?start=" + pending.challenge}};
  }
  if (pending.challenge.empty() || o.value("challenge", "") != pending.challenge)
    throw Fault("expired", "Get a new Telegram link.");
  auto& owner = first_ ? *first_ : *this;
  std::string account;
  Bytes vk;
  {
    std::lock_guard l(owner.m_);
    if (!owner.me_ || owner.hold_) throw Fault("signed-out", "Sign in first.");
    account = owner.me_->vault;
    vk = owner.me_->vk;
  }
  auto p = vpn_.run(Way::any, 20000, &s->stop, [&] {
    auto info = finishBot(http_, token, pending, pc_.config, &s->stop);
    bool existing = false;
    {
      std::lock_guard l(m_);
      for (auto& [entry, place] : places_) if (entry.at("id") == info.at("id")) existing = true;
    }
    connectBot(http_, info, token, view(vk), pc_.config, existing, &s->stop);
    return info;
  });
  wipe(vk);
  s->stop.check();
  if (have() != s || owner.vault() != account) throw Fault("signed-out", "Sign in first.");
  pending = {};
  owner.put(botDrawer(account, p.at("id")), token);
  return addPlace(p);
}
}  // namespace ms
