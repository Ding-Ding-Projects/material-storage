# The lock screen of the iPhone

`phone/ios/Live` draws what the app has going on the lock screen and in the Dynamic Island, and a widget for the Codex
resets. `ui/src/ios/live.ts` decides what is said there, and `phone/ios/App/App/LivePlugin.swift` carries it over.

## What is shown

| What | When it comes | When it goes |
| --- | --- | --- |
| Files going in or out, and the copies to the storage places | After four seconds of work, or when the app is left while something goes on | 15 minutes after the end |
| A link that is open | While its end is less than eight hours away | When the link ends |
| A time of one's own for Codex, counted down | When the switch is on and the time is less than eight hours away | At that time |
| The estimate from codex-reset.com | When the switch is on and there is no such time | After eight hours, or when switched off |
| The widget | When the person adds it | Stays |

- Only numbers are shown. **Show file names there** is a switch of its own and is off at first.
- "Copied" is said only when a storage place has said that the files are there. Otherwise it says that they are locked, and
  that the copies are not finished.
- What nobody renewed for three minutes (files) or a quarter of an hour (the estimate) says by itself when it was last known.
- The switches are in **Settings, On the lock screen**, and on the page of the reset meter.

## What iOS allows

- A live activity ends after eight hours, and its last state may stay on the lock screen for four more
  ([Apple](https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities)). A reset can be
  days away, so there is a widget too. It may use the network itself and refreshes while the iPhone sleeps, when iOS lets it.
- The app has to be open when a live activity starts. Later it can also change it in the background.
- From iOS 26 on, the system shows its own progress for work that it lets go on in the background, with a way to stop it
  ([Apple](https://developer.apple.com/documentation/backgroundtasks/performing-long-running-tasks-on-ios-and-ipados)). While it
  does, `systemShows(true)` keeps the app's card for files away, so that there are not two.
- iOS 16.2 is needed, and iOS 17 for the buttons. Before that there is only the widget.

## What it asks of Apple

Nothing new. The part has the bundle ID `dev.dingding.materialstorage.live` and no right of its own, so the workflow
[TestFlight](TESTFLIGHT.md) can have it signed with the key that is there. The file for a signing tool is made without it.

## Without Apple's push service, and what it would take

With push, the estimate could change on the lock screen while the iPhone sleeps. It is **not built**, because everything above
works without it: the countdown runs by itself, files go up only while the app may run anyway, and the widget reads the
estimate on its own. This is what it would take
([Apple](https://developer.apple.com/documentation/activitykit/starting-and-updating-live-activities-with-activitykit-push-notifications)):

1. **Apple account, only its owner can do this:** tick **Push Notifications** at the app's identifier, and make a key under
   **Keys** with **Apple Push Notifications service**. It would go into the secrets of a GitHub environment and nowhere else.
2. **A sender that runs while the iPhone sleeps.** This project has no server. A timed GitHub workflow could do it, some minutes
   late at times. It would have to know a token of each iPhone, or use one broadcast channel for everyone.
3. **What the sender could see:** the estimate, which is public, and with tokens how many iPhones want it and when one starts.
   With a channel it sees not even that. File names, keys and progress would never go there.

A channel is the better way of the two, should it be wanted one day.
