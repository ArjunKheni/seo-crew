# Search Console and GA4

Read-only and optional. These connectors are tested with mocked requests only, **never against real Google accounts**.

## You do these in Google's consoles

1. In [Google Cloud](https://console.cloud.google.com), create or pick a project.
2. Enable the **Google Search Console API** (and the **Google Analytics Data API** for GA4).
3. Create a **service account** and download a JSON key. Store it **outside this project** and restrict it (`chmod 600 file.json`).
4. In [Search Console](https://search.google.com/search-console): your property → Settings → Users and permissions → add the service account's email as a **Restricted** user.
5. GA4 (optional): Admin → Property access management → add it as **Viewer**.

## Config

Only the path to the key file goes in the config.

```json
"analytics": {
  "searchConsole": { "property": "sc-domain:your-site.com", "credentialsFile": "/home/you/keys/sc.json" },
  "ga4": { "propertyId": "", "credentialsFile": "", "ctaClickEvent": "" },
  "staleAfterDays": 5,
  "dropAlertPercent": 30
}
```

A URL-prefix property is written like `https://your-site.com/`. Then:

```bash
npm run doctor
npm run service
npm run cli -- analytics
```

## What is imported

- Search Console: date, query and page, 28 days ending 3 days ago.
- GA4: organic sessions by landing page, 28 days ending yesterday, plus one event count if `ctaClickEvent` is set.

Missing days, truncation or thresholding mark an import incomplete, which suppresses traffic alerts. Conversions stay `unknown`: no attribution source is connected. Rankings appear a few days behind.

## Without Google access

`npm run cli -- import-analytics --file dataset.json` imports a file in the shape of `fixtures/analytics/search_console.json`. Set `synthetic` honestly.
