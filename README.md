this is readme for gerry the salmander

## Real state maps

The 44 states with multiple voting House seats are playable. The presets group
neighboring 2020 Census areas within counties. California, Hawaii, Maine, Michigan,
Oregon, and West Virginia use Census tracts because their voting district files
are missing or incomplete. The rest use voting districts. They use [2020 and 2024 county returns](https://github.com/tonmcg/US_County_Level_Election_Results_08-24)
for Biden and Trump or Harris and Trump, respectively. Use the election year selector
to compare results on the same district lines. Turnout follows 2020 Census population. Local shares use relative density,
location and seeded variation calibrated separately to each county. These estimates
preserve county and statewide counts. Boundary details are simplified for the game view. Small areas
separated by water are linked to a nearby region for play. Connecticut’s 2024
returns use the [Secretary of the State’s historical-county summary](https://portal.ct.gov/-/media/sots/electionservices/statementofvote_pdfs/2024_statement_of_vote.pdf).
Hawaii’s returns include Kalawao with Maui, and its map focuses on the main islands.

Source files are from the U.S. Census Bureau:

- [2020 cartographic boundary files](https://www.census.gov/geographies/mapping-files/time-series/geo/carto-boundary.2020.html) — Voting Districts and Census Tracts (1:500,000 shapefiles).
- [2020 Redistricting Data (P.L. 94-171)](https://www2.census.gov/programs-surveys/decennial/2020/data/01-Redistricting_File--PL_94-171/) — 2020 population and place locations.

Run `python scripts/build-preset-geography.py <data-directory>` to regenerate
the original seven presets. Run `python scripts/build-expanded-presets.py <data-directory>`
to rebuild the 37 additional presets. The script headers list their dependencies and files.

## Maps saved to your profile

`Save map` stores a named, private copy of the full map geometry, original voters,
drawn districts, active matchup, and election swing. `My maps` reopens or deletes
saved copies. There is a limit of 20 maps per account. Each save is a new copy;
opening one warns before replacing a current district plan. Saving is available
to every signed-in account, without a premium requirement. Guests can still play.

The existing account widget owns login. Its member menu links to
`https://gerry.shauryaswebsites.com/?maps=1`. The legacy singular domain redirects
to that canonical domain so browser cookies remain first-party.

Gerry's Worker verifies each API request through the `user-management` service
binding. It selects a separate SQLite Durable Object by the verified immutable
user ID. Client-provided user IDs never choose an owner. No changes to the
central authentication database are required. The Durable Object namespace is
provisioned by the `saved-maps-v1` migration in `wrangler.toml` during deployment.

Deploy the companion account-widget update (canonical Gerry trusted origin,
`shaurya:auth-open` event, and My Gerry maps link), then deploy this repository
using `npm ci && npm run deploy`. Existing Cloudflare Workers Builds deployments
can continue to use `npx wrangler deploy --assets=.`; Wrangler now picks up the
Worker, auth binding, and storage migration from the committed configuration.
`.assetsignore` excludes server sources, tests, dependency files, and development
configuration from static hosting.

Validation: `npm test` checks snapshot restoration, authorization, origin
checks, quotas, request sizes, and account isolation. `python3 scripts/test.py
saved-maps` runs the added browser integration tests; `python3 scripts/test.py`
runs the full browser suite. Cloudflare credentials are needed only for a real
deployment, not for tests or `npx wrangler deploy --dry-run`.
