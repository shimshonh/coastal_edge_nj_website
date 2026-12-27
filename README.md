# Coastal Edge website

Static site for coastaledgenj.com with two small server functions (lead emails and the AI assistant).

## What is here

| Path | What it is |
| --- | --- |
| `sitedata.py` | All content: unit status, listed prices, floor plans, amenities, FAQ, contact details |
| `src/templates/` | Page layouts |
| `src/static/` | Styles, script, photos, floor plan images, PDFs, fonts |
| `build.py` | Builds the site into `dist/` and writes `lib/facts.json` for the assistant |
| `api/lead.js` | Receives every form and emails it to the sales inbox |
| `api/chat.js` | The AI assistant. Answers only from `lib/facts.json` |
| `tools/` | Photo and floor plan preparation, local preview server, function tests |
| `vercel.json` | Hosting settings, including redirects from the old WordPress PDF links |

## Updating availability or prices

1. Open `sitedata.py`.
2. Change the letters in `_STATUS` (A = available, U = under contract, S = sold). Each row is a floor, each letter is a unit in order (x01, x02, ...).
3. A price shows only for units listed in `PUBLIC_PRICES`. Add a unit there only when it is publicly listed. Everything else shows "Request pricing". Never put internal prices in this file, because everything in it is published.
4. The sold counter ("13 of 36 residences sold") counts the letters in `_STATUS`, so it updates by itself.
5. "Just listed" and "Recently sold" tags come from `UNIT_TAGS`. Add a unit when it is listed or closes, and take it out after a month or so.
6. Change the `updated` date near the top of the file.
7. Run `python3 build.py` and deploy.

## Preview on your computer

```
python3 build.py
python3 tools/serve.py 8080
```

Then open http://127.0.0.1:8080. In this preview the forms answer "thank you" without sending anything and the assistant is off.

## Going live (Vercel)

1. Import the repository in Vercel. No framework. The settings in `vercel.json` do the rest.
2. Add these environment variables in Vercel:
   - `ANTHROPIC_API_KEY`: key for the AI assistant (console.anthropic.com).
   - `RESEND_API_KEY`: key for sending lead emails (resend.com). The coastaledgenj.com domain is verified in Resend (12/27/26, DNS at Namecheap), so mail goes out from `leads@coastaledgenj.com`.
   - Optional: `LEAD_TO` (default `info@coastaledgenj.com`, comma separated for more than one), `LEAD_FROM`, `CHAT_MODEL`.
3. Add the domain coastaledgenj.com in Vercel and point the DNS records where Vercel says.

## Spam and bot filtering

Every form and the assistant go through the checks in `lib/lead.js`. No outside service or account is needed.

- Dropped without an email: a hidden field only bots fill in, and anything not sent by the site's own script.
- Sent back to the visitor to fix: no name, a made up or throwaway email address, an email domain that cannot receive mail (unless a real phone number was given).
- Every other lead gets a lead quality score from 1 to 10 (SCALE in lib/lead.js, approved by the owner 12/27/2026): Bad 1 to 3 held, Low 4 emailed, Medium 5 to 7, High 8 to 10. Claude scores it when ANTHROPIC_API_KEY is set, otherwise it is guessed from the form. Warning signs below add spam points, and every 10 points lowers the best possible score by 1. Affordable housing asks are Low at most. Google Ads counts ADS_MIN and up. Each warning sign adds points (sent within 3 seconds, sent from outside the website, links, sales pitch wording, a name that is not a name, a fake phone, an email that does not work). When `ANTHROPIC_API_KEY` is set, Claude also reads the lead and gives its own score, and the higher of the two counts.
  - Under 20: emailed as normal. The score is at the bottom of the email.
  - 20 to 79: emailed with `[Check, quality N/10]` at the start of the subject. A mail filter on that subject keeps them out of the main inbox.
  - 80 or more: not emailed. Kept in the Vercel logs, and sent to `LEAD_SPAM_TO` if set.
  - Change the cut offs with `SPAM_FLAG` and `SPAM_HOLD`.
- Thank-you email: with `AUTO_REPLY=on`, a lead scoring under 20 gets a thank-you from info@coastaledgenj.com asking if they prefer a call or email and the best time. On since 12/27/26 (domain verified in Resend).
- Each visitor is limited to 8 forms and 30 assistant questions per 10 minutes. The assistant only answers requests that come from the chat box on this website.

The sales phone number is set once, in `sitedata.py` (`phone_display` and `phone_tel`). It shows in the footer, on the contact page, in the phone menu and in the FAQ, and the assistant gives it when asked.

## Lead vetting and follow-up (off until LEAD_FLOW=on)

`lib/flow.js`, `api/vet.js` (the email buttons) and `api/followup.js` (run daily by Vercel at 15:00 UTC). Flowchart: `Coastal Edge lead workflow.pdf` in the project files.

1. A lead scoring under 20 gets an email from info@ with buttons: tour, call me, email me, just browsing.
2. Tour or questions: intro email to the buyer, agent copied (owner not copied), with the agent's phone and the buyer's details.
3. Day 2: "Did Mike reach you?" Not yet, or no answer by day 4, emails the owner and the agent.
4. About day 12: "How was your experience?" The answer goes to the owner.
5. Mondays: summary of the last 30 days to the owner.

To turn it on, in Vercel: verify coastaledgenj.com in Resend, add Storage > Upstash Redis to the project (sets KV_REST_API_URL and KV_REST_API_TOKEN), then set AGENT_NAME, AGENT_EMAIL, AGENT_PHONE, OWNER_EMAIL, LEAD_SECRET and CRON_SECRET (any long random text), and LEAD_FLOW=on. Redeploy. `node tools/test-flow.js` tests it without sending anything.

## Google Sheet of every lead

`lib/sheet.js` writes one row per lead (spam score, result, answer, intro to Mike, contact confirmed, rating) to the owner's sheet "Coastal Edge Website Leads" through the Apps Script in `tools/sheet-script.gs`. On since 12/27/26: `SHEET_WEBHOOK_URL` is set in Vercel (`SHEET_SECRET` is optional). Bots dropped by the trap field are not logged; held spam is.

The sheet has a "Your pick" dropdown (Spam / Real / Not sure). Every 10 minutes at most, the spam check reads the rows marked Spam or Real: a sender marked Spam is held next time, a sender marked Real always goes through, and the latest 40 picks are shown to the AI scorer as examples. A second tab, "Chats", gets one row per chat conversation (start time, page, number of questions, whether they left contact details, the lead ID, and the full transcript). The assistant offers once, after the second question, to have the team follow up, and asks whether they prefer a call, text or email; that lands in the lead's "Prefers" column. After changing the Apps Script, use Deploy > Manage deployments > edit > New version so the same URL runs the new code.

## Checks

`node tools/test-api.js` runs the lead and assistant functions against stand-ins. Nothing is sent.

## Before launch

- Replace the MLS watermarked photos in `src/static/img/photos/` with the photographer's originals (same file names), or rerun `tools/images.py` on them.
- Confirm the tax abatement wording in the FAQ, and the legal line in the footer.
