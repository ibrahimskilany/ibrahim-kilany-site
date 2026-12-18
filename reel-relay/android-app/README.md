# ReelRelay Android app

A small native shell around the same Python engine as the Windows version, using
[Chaquopy](https://chaquo.com/chaquopy/):

- `RelayService` is a foreground service. It runs `reelrelay.android.start()` (Python),
  which serves the dashboard on `http://127.0.0.1:8765`, and holds a wake lock so posting
  keeps working with the screen off. It restarts on boot and after updates (`BootReceiver`).
- `MainActivity` shows the dashboard in a full-screen WebView. Sign-in pages and outside
  links open in the phone's browser; Google refuses sign-in inside apps.
- The Python code is copied from `../reelrelay` at build time, so both versions stay identical.

## Build

Needs JDK 17+, the Android SDK (platform 35, build-tools 35) and Python 3.13 with pip on
`PATH` (Chaquopy uses it to install the Python packages).

```sh
echo "sdk.dir=/path/to/android-sdk" > local.properties
./gradlew assembleRelease        # app/build/outputs/apk/release/app-release.apk
```

### Signing
Without `keystore.properties` the APK is signed with the debug key. To ship updates that
install over an existing copy (and keep its logins), always sign with the same key:

```
storeFile=/path/to/reelrelay.jks
storePassword=…
keyAlias=reelrelay
keyPassword=…
```

`keystore.properties` and `*.jks` are git-ignored: keep the key safe outside the repository.
`wheels/` holds a pure-Python wheel of `pyaes` (a Telethon dependency only published as source).
