# Resends gränser på gratisnivån

Läst 2026-12-29. Citaten är tagna direkt ur dokumentationens markdown-filer, om inget annat sägs.

| Gräns | Värde | Citat | Adress |
|---|---|---|---|
| Mejl per dygn | 100 | "Transactional emails: daily email quota of 100 emails/day and 3,000 emails/month." | https://resend.com/docs/knowledge-base/account-quotas-and-limits |
| Mejl per månad | 3 000 | samma mening | samma |
| Domäner | 3 verifierade | "Domains: up to 3 verified domains." | samma |
| Hastighet | 10 anrop per sekund och team | "The default maximum rate limit is **10 requests per second per team**." | https://resend.com/docs/api-reference/rate-limit |

Prissidan, https://resend.com/pricing, anger också 100 per dag, 3 000 per månad och 3 domäner. Domängränsen höjdes från 1 till 3 den 25 augusti 2026: https://resend.com/changelog/three-domains-on-the-free-tier (båda lästa genom WebFetch).

## Detaljer som påverkar appen

- **Mottagna mejl räknas också:** "This quota includes both sent and received emails." Varje mottagare i To, CC och BCC räknas för sig.
- **Dygnet är ett UTC-dygn:** "It is not a rolling 24-hour window". Det börjar om 01.00 svensk vintertid och 02.00 sommartid.
- **Slut på kvoten:** svaret är `429` med `daily_quota_exceeded` eller `monthly_quota_exceeded`. "Resend doesn't queue or retry that email."
- **För många anrop:** också `429`. "There is no separate burst allowance above the stated limit."
- **Hastighetsgränsen delas** av alla nycklar och domäner i samma team.
- **Studsar under 4 % och skräppost under 0,08 %**, annars kan utskicken pausas.
