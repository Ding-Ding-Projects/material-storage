# Windows drive connections

See [tracking issue 1](https://github.com/Ding-Ding-Projects/material-storage/issues/1). The native engine now handles both requests and restores both kinds of destination. Local tests cover cross-client reads, signed requests and optional-copy safety. Verify the combined release and installed version before testing with dedicated live accounts. Preserve pending transfers.

## Telegram bot
The native drive uses a dedicated bot, a private Start challenge and a pinned encrypted index. See [setup and recovery](drive/README.md#telegram-bot-on-windows). Local simulated tests verify pairing and restore. Record the released build, installed version and live recovery in [#3](https://github.com/Ding-Ding-Projects/material-storage/issues/3) without including private identifiers or credentials. Quay.io uploads were observed on 0.1.185. Live per-provider recovery and Hugging Face remain unverified.
