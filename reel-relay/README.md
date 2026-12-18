# ReelRelay

ReelRelay runs on your own Windows PC or Android phone. It watches Telegram groups and channels you are a member of. When someone posts a new video there, ReelRelay downloads it and posts it to your **YouTube (Shorts)**, **Instagram (Reels)** and **TikTok** accounts, either right away or on a schedule you choose.

```
Telegram groups ──► download ──► queue (one entry per account) ──► YouTube / Instagram / TikTok
  (your account)    (dedupe)     immediate · daily time slots · every N minutes · max per day
```

- Reads Telegram with **your own account**, so no bot needs to be added to the groups.
- If the same video appears twice, even in two different groups, it is posted only once.
- Each platform gets a suitable caption: links and @mentions are removed, your hashtags are added, YouTube gets a title and `#Shorts`, and Instagram is capped at 30 hashtags.
- Temporary errors are retried automatically. Permanent errors show up in the dashboard with a Retry button.
- When the app restarts, it picks up any videos posted while it was off.
- A local dashboard at **http://127.0.0.1:8765** shows the queue and lets you pause posting, post now, skip, retry, test logins and add a video by hand.
- Everything stays on your device in the `data/` folder (videos, logins and the queue database).

> Only repost videos you have the rights to. The platforms remove reuploaded content and can ban accounts that repost other people's videos without permission.

---

## 1. Get your keys (one time)

| Platform | Where | What you get |
|---|---|---|
| Telegram | https://my.telegram.org → *API development tools* | `api_id`, `api_hash` |
| YouTube | [Google Cloud Console](https://console.cloud.google.com/) → new project → enable **YouTube Data API v3** → *OAuth consent screen* (External, add yourself as test user) → *Credentials* → **OAuth client ID, type "Desktop app"** → download JSON | `client_secret.json` (put it in the `reel-relay` folder) |
| Instagram | Your Instagram must be a **Professional (Business or Creator)** account linked to a **Facebook Page**. In [Meta for Developers](https://developers.facebook.com/), create an app (type *Business*) and add the *Instagram* product with Facebook Login for Business. | App ID, App Secret |
| TikTok | [TikTok for Developers](https://developers.tiktok.com/) → create an app → add **Login Kit** and **Content Posting API** (turn on *Direct Post*) → scopes `user.info.basic`, `video.publish` → add a redirect URI (any https page you own, e.g. `https://yourdomain.com/tiktok-callback`) | Client key, Client secret |

**Platform limits you should know about**

- **TikTok:** until TikTok reviews (audits) your app, everything you post is **private** (only you can see it). ReelRelay falls back to private automatically and marks those posts *"posted as private"*. To post publicly, submit the app for audit in the TikTok developer portal.
- **YouTube:** the free API quota allows about **6 uploads per day**. While the Google project is unverified, uploads may be locked to private. To post publicly, submit the project for verification and an API audit.
- **Instagram:** up to 50 API posts per 24 hours. Reels must be 3 seconds to 15 minutes long.

## 2. Install

### Windows
1. Install Python 3.10 or newer from https://www.python.org/downloads/ and tick **"Add python.exe to PATH"** during setup.
2. Copy the `reel-relay` folder anywhere on the PC.
3. Double-click **`windows\setup.bat`**. This installs everything and opens `.env` and `config.yaml` in Notepad.

### Android
1. Install **Termux** from **F-Droid** (the Play Store version is outdated). Optional: also install **Termux:API** and **Termux:Boot** from F-Droid.
2. In Termux, run:
   ```sh
   pkg install -y git
   git clone https://github.com/ibrahimskilany/ibrahim-kilany-site
   mv ibrahim-kilany-site/reel-relay ~/reel-relay && cd ~/reel-relay
   bash android/setup-termux.sh
   ```
3. In Android settings, open Termux → **Battery → Unrestricted**. Otherwise Android stops the app in the background.

## 3. Configure

Fill in **`.env`** with the keys from step 1, then edit **`config.yaml`**:

- `telegram.chats`: the groups to watch (see step 4 for how to get their IDs).
- `accounts`: one entry per account to post to, each with its own schedule. You can list several accounts on the same platform.
- `captions`: your hashtags and caption template.

Schedule examples:

```yaml
schedule: { mode: immediate }                                 # post as soon as it arrives
schedule: { mode: slots, times: ["09:00", "14:00", "20:00"] } # one video per time slot
schedule: { mode: interval, minutes: 90, max_per_day: 8 }     # spaced out, with a daily cap
schedule: { mode: immediate, delay_minutes: 30 }              # wait 30 min after arrival
```

## 4. Log in (one time)

| Step | Windows | Android (Termux, in `~/reel-relay`) |
|---|---|---|
| Telegram login, then list your groups | `windows\telegram-login.bat` | `.venv/bin/reelrelay telegram-login` then `.venv/bin/reelrelay list-chats` |
| Connect each account | `windows\connect-account.bat` → type e.g. `my_youtube` | `.venv/bin/reelrelay auth my_youtube` |
| Test everything | `.venv\Scripts\reelrelay check` | `.venv/bin/reelrelay check` |

Telegram asks for your phone number and the login code it sends you. Copy the IDs that `list-chats` prints into `telegram.chats`.

How `auth` works for each platform:
- **YouTube:** a browser opens. Sign in to Google and allow access.
- **TikTok:** open the link it prints and approve. You'll land on your redirect page; copy the full address from the browser bar and paste it back into the app.
- **Instagram:** in [Graph API Explorer](https://developers.facebook.com/tools/explorer/), pick your app and generate a user token with `instagram_basic`, `instagram_content_publish`, `pages_show_list` and `business_management`. Paste it in. ReelRelay exchanges it for a 60-day token and prints your Instagram user ID, which goes in `.env` as `INSTAGRAM_USER_ID`. Run `auth` again before the 60 days are up.

## 5. Run

- **Windows:** double-click `windows\start.bat`. It opens the dashboard. To start automatically in the background each time you sign in, run `windows\autostart-on.bat` (undo with `autostart-off.bat`).
- **Android:** `bash android/start.sh`. This keeps the phone awake for the app and opens the dashboard. With Termux:Boot installed and opened once, ReelRelay also starts when the phone boots.

Run it on **one device at a time**. Both devices would log in to Telegram with the same account and post the same videos twice.

### Seeing the dashboard from another device
To open the dashboard from your phone while ReelRelay runs on the PC (or the other way round), set `dashboard.host: 0.0.0.0` and a `DASHBOARD_PASSWORD` in `.env`. Then browse to `http://<that device's local IP>:8765`. Only do this on your home Wi-Fi.

## Commands

```
reelrelay run                 watch Telegram and post (keeps running)
reelrelay run --no-telegram   only post what is already queued
reelrelay telegram-login      log in to Telegram
reelrelay list-chats          your groups/channels with their IDs
reelrelay auth <account>      connect an account from config.yaml
reelrelay check               test config and all logins
reelrelay status [--status failed]
reelrelay retry <id> … | --all-failed
reelrelay add-file video.mp4 --caption "text"
```

## How a failed post is handled
- **Temporary problems** (no internet, rate limits, server errors, YouTube quota) are retried after 5, 10 and 20 minutes, up to `max_attempts` tries.
- **Permanent problems** (missing or expired login, video rejected) are marked *failed* immediately. The error says what to fix. Fix it, then press **Retry**.
- If the app is closed **while** a video is uploading, that post is marked *failed* instead of being retried, so it can't go out twice. Check the account, then press Retry if the video didn't appear.
- A video file is deleted once every account has posted or skipped it. Files of failed posts are kept so Retry still works. Set `keep_files: true` to keep everything.

## Development
```sh
pip install -e ".[test]"
pytest
```
