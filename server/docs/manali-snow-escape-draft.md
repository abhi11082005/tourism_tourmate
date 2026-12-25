# Manali Snow Escape — draft import

- **Slug:** `manali-snow-escape`
- **Category:** Adventure
- **Duration:** 4 days / 3 hotel nights; Delhi pickup and drop-off
- **Draft base price:** INR 12,499 per traveler; 16 seats per planned departure
- **Status:** unpublished; no departures or refund ladder created

## Apply

From `server/`, with the intended database configured, run `npm run migrate`.
The package migration adds the package if its slug is absent and leaves any existing
package details untouched. The following map migration fills a missing start point
and adds its eight linked pins only if the matching unpublished tour has no linked
stops. It preserves existing start coordinates, existing stop sets and published tours.
The migration runner applies each file only once. Open Admin → Tours to review the draft.

Before publishing, confirm hotel/transport availability, price and add-ons,
dates, pickup logistics, capacity, cancellation/refund terms, image loading and
visible image attribution. Open confirmed departure slots through the admin
wizard; after publishing, run `npm run rag:index -- --tour <tour UUID>` with
the configured embedding service if needed for tour-specific assistant retrieval.
Neither bookings nor embeddings are created by the migration.

## Map points

The existing `tour_attractions` links drive the public TourDetail map and its
numbered stop chips. These are eight distinct locations in first-visit order.
The itinerary repeats the same pins on the return day; the existing map draws
straight segments between unique pins, not live road navigation. Delhi and
town-centre pins are approximate reference locations, not confirmed boarding,
hotel or rest-stop addresses. Solang Valley access remains weather-dependent.

| Order | Stop | Latitude | Longitude | Coordinate source |
| --- | --- | --- | --- | --- |
| 1 | Delhi | 28.6327 | 77.2196 | [Map reference](https://mapcarta.com/Delhi) |
| 2 | Mandi | 31.709 | 76.9395 | [Map reference](https://mapcarta.com/Mandi) |
| 3 | Kullu | 31.9579 | 77.1089 | [Map reference](https://mapcarta.com/Kullu) |
| 4 | Manali | 32.2455 | 77.1873 | [Map reference](https://mapcarta.com/Manali) |
| 5 | Hidimba Devi Temple | 32.24844 | 77.18084 | [Map reference](https://mapcarta.com/W1222801833) |
| 6 | Old Manali | 32.25573 | 77.176099 | [Map reference](https://yandex.com/maps/114645/himachal-pradesh/geo/old_manali/3594820164/) |
| 7 | Mall Road | 32.24441 | 77.18947 | [Map reference](https://mapcarta.com/W305817062) |
| 8 | Solang Valley | 32.316 | 77.157 | [Map reference](https://en.wikipedia.org/wiki/Solang_Valley) |

Existing nearby same-name attractions are reused, not edited. Unmatched pins
are inserted into the shared attraction catalog using its existing MUST_VISIT
category, so they may also appear in Explore, independent of tour publication.
Transit points explicitly describe reference-only visits; visit durations are
estimates and do not guarantee a halt. Newly created pins have no image until
public image attribution has been confirmed.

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
