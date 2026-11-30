# Evidence still missing

As of 2026-11-30. Save new files in `docs/evidence/phase-f/` and add a row to [evidence/EVIDENCE.md](evidence/EVIDENCE.md). **Cover every email address, the account ID and user names** before saving: the repository is public.

## Capture before submitting

| # | Missing | What to capture | Closes |
| --- | --- | --- | --- |
| 1 | College self sign-up | With a real `@rub.edu.bt` address, on the live site: the sign-up form, the "enter code" step, the signed-in menu. Cover the address and the code | A1, G4 |
| 2 | Summary email received | The 20:00 email: message text only, no inbox list or addresses | D3 |
| 3 | Alarm email received | One alarm email, message text only. If you no longer have one, run `scripts/check-dlq-aws.sh` between 07:00 and 21:30 (about 15 minutes; it changes the system for the test, then restores it) | O3 |
| 4 | Current page design | `screenshots/01` was retaken on 2026-11-30. `02` to `11` and `80` to `88` still show the **old** design. They need a signed-in student and staff, and most need test orders (80 to 82 and 84 also a test menu item). Retake: menu, cart, pickup code, staff board (new, preparing, ready), Ready banner, phone width, empty board, menu editing, order limit, polling | Report and slides |
| 5 | Ready sound on the live site | A short phone or screen video with sound: staff presses Mark ready, the student hears two beeps | S9 |
| 6 | Full demo run and backup video | One take from sign-up to banner, following [DEMO.md](DEMO.md) | G4 |
| 7 | Team contributions | Names, student numbers and work of each member, in [REPORT.md](REPORT.md) section 11. Confirm whether there are three or four members | Report |
| 8 | Photo credits | For each of the 8 photos in `frontend/images/`: who took it or where it came from, and why you may use it. Replace any you cannot show this for. Give butter tea its own picture | Report appendix |

## Worth doing if there is time

| # | Missing | What to capture | Note |
| --- | --- | --- | --- |
| 9 | Full security check on the current system | `node scripts/security-check.js` output. The last run after photo upload stopped part way | The script only reads |
| 10 | Clean WebSocket test on the latest deployment | `node scripts/check-events-aws.js live` with all browser tabs of the app closed (the last run was 17 of 19) | Creates test orders |
| 11 | Console views of the current stacks | CloudFront origins including the photo bucket (image 25 is older) | Read only |
| 12 | Order limit with more than one task | Only with two tasks forced; otherwise leave it listed as a limitation | Changes capacity |

## Cannot be captured (not built or not achieved)

- X-Ray traces: not built.
- 4 tasks under 100 users: did not happen. Report it as measured.
- `order-service` at 4 tasks: it reached 3.

## Fix before the demo or any deployment

- `frontend/images/kewa-datshi.jpg` is on one laptop and not in git. It is not the earlier watermarked file, but its source is not recorded. `scripts/deploy.sh` publishes every `.jpg` in that folder from the laptop, so **move it out before running the script** unless you may use it (the pipeline is not affected).
- The live menu has an item **"kewa datsi"** with an uploaded copy of the same picture. Check that you may use it and fix the spelling, or delete the item, before taking screenshots.

## Privacy, for the team to know

- The account ID was masked on 2026-11-30 in the two files that still held it (`PLAN.md` and one `evidence/phase0/` file). An earlier count of four was wrong. It remains in the git history.
- A student college email was masked in one evidence file on 2026-11-30. It stays in the git history, including commit author fields.

## Documents now out of date

- [REQUIREMENTS.md](REQUIREMENTS.md): D1, P7, P8 and O4 have new evidence in `evidence/phase-f/`.
- [TECHNICAL.md](TECHNICAL.md) and [DEMO.md](DEMO.md) still say the scheduled summary or the 07:00 start was not observed.
- [`../README.md`](../README.md) gives older test counts.
