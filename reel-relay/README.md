# ReelRelay

ReelRelay runs on your own **Windows PC** or **Android phone**. It watches Telegram groups and channels you are a member of. When someone posts a new video there, ReelRelay downloads it and posts it to your **YouTube (Shorts)**, **Instagram (Reels)** and **TikTok** accounts, either right away or on a schedule you choose for each account.

```
Telegram groups ──► download ──► queue (one per account) ──► YouTube · Instagram · TikTok
  (your account)    (no repeats)    right away · set times · every few hours · daily cap
```

You control everything from a dashboard in your browser at **http://127.0.0.1:8765**: setup, the queue, pausing, retrying, and adding a video by hand. You never need to edit files or use a terminal after installing.

> Only repost videos you have the rights to. The platforms remove reuploaded content and can ban accounts that repost other people's videos without permission.

---

## Install

### Windows (desktop app)
1. Run **`ReelRelay-Setup-1.2.exe`**. No administrator rights are needed.
   Windows may say "Windows protected your PC" because the app isn't from a known publisher: press **More info → Run anyway**.
2. Keep the ticks on **Desktop shortcut** and **Start with Windows** (so it keeps posting after a restart) and press **Install**.
3. ReelRelay opens in its own window and walks you through setup.

Closing the window does **not** stop ReelRelay: it keeps watching your groups and posting in the background. Open it again from the desktop or Start menu. To stop it completely, use **Settings → Quit ReelRelay**. Uninstall it from Windows **Settings → Apps**; you're asked whether to keep your settings and logins.

There is also **`ReelRelay-1.2-portable.zip`**: unzip it anywhere and double-click `ReelRelay.exe`, no installing. Your settings and logins are kept in `%LOCALAPPDATA%\ReelRelay` either way.

<details><summary>Alternative: run it from the source code with your own Python</summary>

1. Install **Python** from https://www.python.org/downloads/ and tick **"Add python.exe to PATH"** in the installer.
2. On GitHub, press **Code → Download ZIP** and extract it anywhere (for example `Documents\ReelRelay`).
3. Open the extracted folder, then `reel-relay\windows`, and double-click **`setup.bat`**.
   Next time, double-click **`windows\start.bat`**. `windows\autostart-on.bat` starts it in the background whenever you sign in (undo with `autostart-off.bat`).
</details>

### Android (app)
1. Copy **`ReelRelay-1.2.apk`** to the phone and tap it.
2. If Android asks, allow installing apps from that source (Chrome, Files or the Claude app). Then tap **Install**.
3. Open **ReelRelay**. Allow notifications, and allow it to **run in the background** when asked. This keeps it working while the screen is off.

The app keeps running in the background with a small "ReelRelay is running" notification, and starts again when the phone restarts. To stop it, tap **Stop** on the notification.
Android 8 or newer is needed (64-bit phones, which is nearly all of them).

Some phone makers (Xiaomi, Huawei, Oppo, Vivo, Samsung) are extra aggressive about stopping background apps. If ReelRelay stops by itself, set it to **No restrictions / Allow background activity** in the phone's battery settings for the app.

<details><summary>Alternative: run it in Termux instead of the app</summary>

Install Termux from F-Droid, download this repository as a ZIP, then in Termux:
```sh
termux-setup-storage
pkg install -y unzip
unzip ~/storage/downloads/*.zip -d ~ && cd ~/*/reel-relay
bash android/setup-termux.sh
bash android/start.sh
```
</details>

Run ReelRelay on **one device at a time**. Two copies would both read your groups and post every video twice.

## Setup (in the dashboard)

The first time you open ReelRelay it shows one step at a time, and nothing else, until it is ready:

1. **Connect Telegram.** Type your phone number. Telegram sends two codes to your Telegram app (in the chat named "Telegram"); type each one when asked, and your Telegram password if you have one. ReelRelay gets your Telegram API keys from my.telegram.org by itself with the first code. If that ever fails, you can still type the keys yourself under "I already have an api_id and api_hash".
2. **Pick your groups.** Tick the groups and channels that post the videos. The ones with the most videos are at the top.
3. **Where videos go.** Two ways:
   - **Easy way (Upload-Post):** make an account at [Upload-Post](https://app.upload-post.com/), copy an API key from its API Keys page, and paste it into ReelRelay. Then press **Sign in to your accounts** and sign in to YouTube, Instagram and/or TikTok on Upload-Post's page. ReelRelay adds each one by itself. Upload-Post's free plan allows 10 videos a month and has no TikTok; its Basic plan ($24 a month when this was written) adds TikTok and unlimited videos. You pay Upload-Post directly.
   - **Free way (your own developer apps):** tap YouTube, Instagram or TikTok, follow the few steps shown, then sign in. Each platform asks for a free developer app once.

After that the home screen shows what is up next, what was posted, and your accounts. Everything else (more accounts, captions and hashtags, other groups, posting a video by hand, the activity log) is under **Settings** at the bottom.

New accounts post a video as soon as it arrives. To post on a schedule instead, open "Options" when adding the account, or "Change when it posts" on its card later.

Each account has its own schedule:

| Option | Meaning |
|---|---|
| As soon as it arrives | the default |
| At set times each day | e.g. 09:00, 14:00, 20:00, one video per time |
| Spaced out | at least N hours between posts |
| Max posts per day | optional cap for any of the above |

## Limits set by the platforms

- **TikTok:** until TikTok reviews (audits) your developer app, every post is **private**. ReelRelay posts privately and labels those posts "posted as private". To post publicly, submit the app for review on developers.tiktok.com.
- **YouTube:** the free API quota allows about **6 uploads a day**. Until Google verifies your Cloud project, uploads may be locked to private.
- **Instagram:** the account must be a **Professional** (Business or Creator) account linked to a **Facebook Page**. You can post up to 50 times a day. The token lasts about 60 days; after that, paste a new one on the account's card.

## When something goes wrong

- **Temporary problems** (no internet, rate limits, server errors) are retried automatically after 5, 10 and 20 minutes.
- **Permanent problems** (login expired, video rejected) show up under **Needs attention** with the reason. Fix it, then press **Retry**.
- If ReelRelay is closed **while** a video is uploading, that post goes to Needs attention instead of being retried, so nothing gets posted twice. Check the account, then press Retry if the video didn't appear.
- Videos are deleted from the device once every account has posted or skipped them.
- Starting ReelRelay while it's already running just opens the dashboard.

Everything stays on your device, in the `data` folder: videos, logins, settings and the queue.

## Advanced

- **Dashboard from another device.** Copy `config.example.yaml` to `config.yaml` and set `dashboard.host: 0.0.0.0` and a `dashboard.password`. Then open `http://<device IP>:8765` on your home Wi-Fi. Connect YouTube on the device that runs ReelRelay.
- **Building the Android app:** see `android-app/README.md`.
- **`config.yaml`** also has filters (`max_duration`, `vertical_only`), `catch_up_limit` and `keep_files`. Settings made in the dashboard win over `config.yaml`.
- **Command line** (`.venv\Scripts\reelrelay` on Windows, `.venv/bin/reelrelay` on Android): `run`, `status`, `retry --all-failed`, `add-file video.mp4`, `check`, `telegram-login`, `list-chats`, `auth <account>`.
- **Tests:** `pip install -e ".[test]"` then `pytest`.
