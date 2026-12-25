# Manali Snow Escape — draft import

- **Slug:** `manali-snow-escape`
- **Category:** Adventure
- **Duration:** 4 days / 3 hotel nights; Delhi pickup and drop-off
- **Draft base price:** INR 12,499 per traveler; 16 seats per planned departure
- **Status:** unpublished; no departures or refund ladder created

## Apply

From `server/`, with the intended database configured, run `npm run migrate`.
The migration adds the package if its slug is absent and leaves any existing
package untouched. The migration runner applies the file only once. If an
administrator previously saved this slug, inspect that row rather than deleting
or overwriting it. Open Admin → Tours to review the draft.

Before publishing, confirm hotel/transport availability, price and add-ons,
dates, pickup logistics, capacity, cancellation/refund terms, image loading and
visible image attribution. Open confirmed departure slots through the admin
wizard; after publishing, run `npm run rag:index -- --tour <tour UUID>` with
the configured embedding service if needed for tour-specific assistant retrieval.
Neither bookings nor embeddings are created by the migration.

## Gallery attribution

The draft uses the previously selected Wikimedia Commons photographs. Sissu is
intentionally excluded because the package does not include a Sissu visit.
For publication, display the following credits with the photos (or in a
customer-visible image credits section), including the original source links
and license links. Alt text includes attribution but is not a replacement for
visible credits. Confirm the file pages and license terms before publication.
Alternatively upload properly licensed and credited images to Cloudinary and
replace the draft URLs.

| Subject | Creator | License | Source |
| --- | --- | --- | --- |
| Snow-covered Manali mountains | Mousumi Choudhury | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Mountain_covered_with_snow_manali.jpg) |
| Manali mountain landscape | Philip Nalangan | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Manali_India_6.jpg) |
| Mountain view in Manali | Kushavart | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Manali_mountains_view.jpg) |
| Manali in winter | Shivendujha | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Manali_in_winter.jpg) |
| Snow-covered Solang Valley | Bleezebub (original), UnpetitproleX (edit) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Solang_valley_under_snow%2C_2015_%28edited%29.jpg) |
| Solang Valley scenery | TulikaPriyadarshini | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Solang_valley_in_manali.jpg) |
| Hidimba Devi Temple in Manali | Thelazyworker | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Hidimba_Devi_Temple_Manali.jpg) |
| Old Manali | Nrr1729 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Old_manali.jpg) |
| Mall Road in Manali | Tanweer Morshed | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Mall_road%2C_Manali_01_by_Tanweer.JPG) |
| Beas River en route to Manali | Shijoy M Mathew | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Beas_River_-_On_the_way_to_Manali%2C_Himachal_Pradesh.jpg) |
| Kullu Valley at dawn | UnpetitproleX | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Kullu_Valley_at_dawn.jpg) |

The photos are destination imagery, not verified photographs of the selected
hotel, transport provider, or a specific TourMate departure.
