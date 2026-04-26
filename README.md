# UK Property Checker

A live UK property lookup app. Enter a postcode + house number and get the property's
EPC rating, floor area (m²), property type, build age, construction details and
estimated annual energy costs — pulled live from the official UK EPC Open Data API.

## How it works

```
Browser  →  /api/property?postcode=…&house=…
                ↓
         Node/Express backend (this repo)
                ↓ Basic auth: email:api-key
         epc.opendatacommunities.org
```

The backend holds your EPC API credentials as environment variables (never in code,
never in the browser), forwards the search to the official API, filters by house
number/name, and returns clean JSON.

## Project layout

```
server/      Express backend that proxies the EPC API
  index.js     ← single file, ~250 lines
  package.json
public/      Static frontend (no build step)
  index.html
  app.js
  styles.css
```

## Run locally

```bash
cd server
npm install
EPC_EMAIL='your-email@example.com' \
EPC_API_KEY='your-64-char-key' \
npm start
```

Then open http://localhost:3000.

## Environment variables

| Variable        | Required | Default | Notes                                                       |
| --------------- | -------- | ------- | ----------------------------------------------------------- |
| `EPC_EMAIL`     | yes      | —       | Email registered at epc.opendatacommunities.org             |
| `EPC_API_KEY`   | yes      | —       | API key from the footer of that site (when logged in)       |
| `PORT`          | no       | 3000    | HTTP port to listen on                                      |
| `CACHE_TTL_MS`  | no       | 24 h    | How long to cache each postcode lookup                      |
| `RATE_PER_MIN`  | no       | 30      | Per-IP request budget per minute                            |

## Deploy options

### Render.com (easiest free-tier option)

1. Push this repo to GitHub
2. New → Web Service → connect the repo
3. Root directory: `server`
4. Build: `npm install`
5. Start: `npm start`
6. Add environment variables `EPC_EMAIL` and `EPC_API_KEY`
7. Done — get a URL like `https://your-app.onrender.com`

The frontend is served by the same Express process from `../public`, so no separate static host is needed.

### Fly.io / Railway / Heroku

Same pattern: point at `server/`, set the two env vars, deploy.

### Vercel / Netlify (serverless)

Convert `server/index.js` into a single API route under `/api/property` and deploy `public/` as the static site. The cache won't persist between cold starts, but the per-request flow is identical.

## API

### `GET /api/property?postcode=SW1A%201RP&house=Flat%202`

Returns:

```json
{
  "property": {
    "address": "Flat 2, 1 Bennet Street",
    "postcode": "SW1A 1RP",
    "propertyType": "Flat",
    "builtForm": "Mid-Terrace",
    "ageBand": "England and Wales: 2012-2021",
    "floorArea": 64,
    "rooms": 2,
    "epcCurrent": "C", "epcCurrentScore": 71,
    "epcPotential": "C", "epcPotentialScore": 78,
    "inspectionDate": "2026-01-16",
    "tenure": "Rented (private)",
    "mainHeating": "Air source heat pump, underfloor, electric",
    "mainFuel": "electricity (not community)",
    "walls": "Timber frame, as built, insulated (assumed)",
    "roof": "Flat, insulated",
    "windows": "Fully double glazed",
    "hotWater": "From main system, plus solar",
    "lighting": "Excellent lighting efficiency",
    "co2PerYear": 0.5,
    "energyPerYear": 88,
    "heatingCostCurrent": 574,
    "hotWaterCostCurrent": 411,
    "lightingCostCurrent": 42,
    "certificateUrl": "https://find-energy-certificate.service.gov.uk/energy-certificate/<lmk-key>"
  },
  "otherCertificates": [ /* earlier assessments for the same address */ ]
}
```

Errors return `{ error, message }` with appropriate HTTP status codes
(400 invalid input, 404 not found, 429 rate limited, 502 upstream issue,
503 missing credentials).

## Coverage notes

- Data covers **England, Wales and Northern Ireland**.
- For Scotland, use the [Scottish EPC Register](https://www.scottishepcregister.org.uk/).
- Roughly 75% of UK homes have an EPC on file. Older owner-occupied homes that haven't been sold or rented since 2008 may not.
- EPC age is recorded in **bands** (e.g. "1950–1966"), not exact years.

## Licence

The data is supplied under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/) and must be attributed. The footer of the app already does this.
