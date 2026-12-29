# Jotbox

A phone app for tasks, chores, ideas and receipts. It is a plain web app with no build step, installed from the browser to the home screen.

- **Speak a task:** tap the red microphone. The app picks a category from the words; you can change it before saving.
- **Two ways to record** (Settings): live, with the phone's speech service (`voice.js`), or after stop, on the phone itself (`recorder.js`, `sound.js`, `speech/`). `speech/` holds Whisper base (OpenAI, Apache 2.0, ONNX export by onnx-community), transformers.js 4.4.0 and onnxruntime-web 1.31.1.
- **Tick-off lists:** tap Itemize in a task and each thing said or typed becomes an item to tick.
- **Calendar:** swipe right on the home screen. Month, week, 3-day, day and schedule views of appointments and dated tasks (`calendar.js`).
- **Side menu:** Google Drive account and sync, calendar views, and settings (`settings.js`) such as colour theme, text size and voice language.
- **Categories as tiles:** each has a name, colour and priority. High priority tiles and tasks come first.
- **Receipts and flyers:** photograph one and the app fills in the appointment date and time it finds (English and German). Check it, then add it to a calendar, which sends the alert. The installed iPhone app offers Google Calendar only, because iPhone does not open calendar files from there.

It also runs as a private page on Claude. There, `store.js` saves to the owner's Claude account instead of the phone; the rest of this file describes installing it from GitHub Pages.

When self-hosted, data is stored only on the phone, in the browser. Google Drive sync is optional (below); without it, removing the app deletes its data. The browser may send speech to Apple or Google to turn it into text.

## Put it on your phone

1. On GitHub: Settings > Pages > Deploy from a branch. Pick the branch and `/ (root)`, then Save.
2. After a minute or two, open the Pages address on the phone.
3. iPhone (Safari): Share > Add to Home Screen. Android (Chrome): menu > Add to Home screen.

Install before adding real tasks: on iPhone, the installed app and the Safari tab keep separate data.

## Google Drive sync

`drive.js` copies tasks and photos to a `Jotbox` folder in the owner's Google Drive, using the `drive.file` permission (only files this app created). To turn it on:

1. In a Google Cloud project, enable the **Google Drive API**.
2. Set up the Google Auth Platform: audience External, scope `.../auth/drive.file`, and yourself as a test user.
3. Create an OAuth client of type **Web application**. Add the Pages address, with its final `/`, as an authorised redirect URI.
4. Put the client ID in `config.js`. Never put the client secret in this repository; the app does not need it.

## Develop

`npm start` serves it at http://localhost:8000, and `npm test` runs the tests.
