# Jotbox

A phone app for tasks, chores, ideas and receipts. It is a plain web app with no build step, installed from the browser to the home screen.

- **Speak a task:** tap the red microphone. The app picks a category from the words; you can change it before saving.
- **Categories as tiles:** each has a name, colour and priority. High priority tiles and tasks come first.
- **Receipts and flyers:** photograph one and the app fills in the appointment date and time it finds (English and German). Check it, then add it to a calendar, which sends the alert. The installed iPhone app offers Google Calendar only, because iPhone does not open calendar files from there.

It also runs as a private page on Claude. There, `store.js` saves to the owner's Claude account instead of the phone; the rest of this file describes installing it from GitHub Pages.

When self-hosted, data is stored only on the phone, in the browser. There is no account, sync or backup yet, so removing the app deletes its data. The browser may send speech to Apple or Google to turn it into text.

## Put it on your phone

1. On GitHub: Settings > Pages > Deploy from a branch. Pick the branch and `/ (root)`, then Save.
2. After a minute or two, open the Pages address on the phone.
3. iPhone (Safari): Share > Add to Home Screen. Android (Chrome): menu > Add to Home screen.

Install before adding real tasks: on iPhone, the installed app and the Safari tab keep separate data.

## Develop

`npm start` serves it at http://localhost:8000, and `npm test` runs the tests.
