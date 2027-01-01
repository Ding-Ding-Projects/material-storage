# Telegram: registering the app

The extra copy at Telegram is built, but every app that speaks with Telegram has to be registered there once, by the person who runs it. Until
then the app shows Telegram as not ready.

1. Sign in at https://my.telegram.org with your own phone number and open **API development tools**.
2. Fill in the form. The title is `Material Storage`: it must not hold the word Telegram. The short name is `materialstorage`, the platform is
   Desktop. The [terms](https://core.telegram.org/api/terms) are for you to read and accept.
3. Put the two values that appear into the secrets of this repository (Settings, Secrets and variables, Actions, Secrets):
   `TELEGRAM_API_ID`, the number, and `TELEGRAM_API_HASH`, the 32 letters and digits. They belong in no file and in no chat.
4. Start the **Desktop release** workflow. The next version offers Telegram.

Every copy of the app holds the two values, as with any other app for Telegram. They name the app, they open no account. Each phone number can
register one app. Telegram watches accounts that are used with other apps, this one included, and can close them.
