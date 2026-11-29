# DocuSense: AI Legal Document Analyser

Upload or paste a contract and get a plain-English summary, risk-rated clauses, a before-you-sign checklist,
evidence-based Q&A, version comparison and Indian-law references.

**Not legal advice.** Have a qualified lawyer review anything important.

## Structure
```
public/index.html   frontend (single page)
api/ai.js           serverless function that calls the Anthropic API (keeps your key private)
vercel.json         function timeout
package.json
.env.example
```

## Run locally
```bash
npm i -g vercel
cp .env.example .env      # add your ANTHROPIC_API_KEY
vercel dev
```
Open http://localhost:3000

## Deploy on Vercel
1. Push this repo to GitHub.
2. vercel.com -> Add New -> Project -> import the repo.
3. Settings -> Environment Variables -> add `ANTHROPIC_API_KEY`.
4. Deploy. Every `git push` redeploys.

## Notes
- Never commit `.env`. If a key leaks, revoke it in console.anthropic.com.
- The built-in rate limit is best-effort. For a public site, also enable Vercel Firewall rate limiting.
- Documents are sent to the Anthropic API for analysis and are not stored by this app.
