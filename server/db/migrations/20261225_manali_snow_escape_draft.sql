-- Create the reviewed Manali package as a draft only.
-- Do not overwrite or publish a tour that an administrator already created.
-- No departures are opened: dates and vendor terms need confirmation.
INSERT INTO tours (
  title, slug, overview, tour_type, base_price, total_seats,
  duration_days, duration_nights, itinerary, inclusions, exclusions,
  options, gallery, refund_policy, is_published
) VALUES (
  'Manali Snow Escape',
  'manali-snow-escape',
  'Escape to the breathtaking Himalayas with Manali Snow Escape, a 4-day, 3-night small-group winter adventure starting and ending in Delhi. Discover mountain landscapes, peaceful pine forests, the historic Hidimba Devi Temple, the charming streets of Old Manali, and the exciting landscapes of Solang Valley. Enjoy comfortable hotel accommodation, scenic road journeys, coordinated sightseeing, and memorable moments with fellow travelers. Ideal for friends, couples, solo travelers, and families. Snowfall, adventure activities, and access to specific locations depend on weather and local road conditions.',
  'ADVENTURE',
  12499,
  16,
  4,
  3,
  $json$
[
  {
    "day": 1,
    "title": "Delhi to Manali | Himalayan road trip",
    "summary": "Depart Delhi early by shared group transport. Travel through the Himalayan foothills with scheduled rest and meal stops along the way. Check in to your Manali hotel on arrival, enjoy dinner and rest overnight. Arrival time depends on traffic and road conditions.",
    "stops": [
      "Delhi",
      "Mandi",
      "Kullu",
      "Manali"
    ]
  },
  {
    "day": 2,
    "title": "Discover Manali | Temples, cafés and mountain culture",
    "summary": "After breakfast, visit Hidimba Devi Temple and explore Old Manali, with time to enjoy local cafés and the Mall Road market. Return to the hotel for dinner and an overnight stay.",
    "stops": [
      "Hidimba Devi Temple",
      "Old Manali",
      "Mall Road",
      "Manali"
    ]
  },
  {
    "day": 3,
    "title": "Solang Valley | Winter adventure",
    "summary": "After breakfast, head to Solang Valley if roads are open. Enjoy the mountain scenery and, when conditions permit, optional snow activities such as skiing or a ropeway ride at your own expense. Return to the hotel for dinner and an overnight stay. Local sightseeing may be substituted if access is restricted.",
    "stops": [
      "Manali",
      "Solang Valley",
      "Manali"
    ]
  },
  {
    "day": 4,
    "title": "Manali to Delhi | Return journey",
    "summary": "Have an early breakfast, check out and return to Delhi by group transport with scheduled meal and rest stops. Arrival may be late depending on traffic and winter road conditions; allow extra time for onward connections.",
    "stops": [
      "Manali",
      "Kullu",
      "Mandi",
      "Delhi"
    ]
  }
]
$json$::jsonb,
  $json$
[
  "Round-trip shared group transport from Delhi",
  "3 nights of standard hotel accommodation in Manali on twin-sharing basis",
  "3 breakfasts and 3 dinners",
  "Scheduled local sightseeing in Manali",
  "Hidimba Devi Temple and Old Manali visits",
  "Solang Valley visit subject to road and weather conditions",
  "Tour coordinator",
  "Regular tolls and parking for scheduled transport"
]
$json$::jsonb,
  $json$
[
  "Lunches, snacks and meals not listed in inclusions",
  "Adventure activities, ropeway tickets and snow-equipment rentals",
  "Personal expenses, shopping and travel insurance",
  "Special vehicle or permit charges where required",
  "Optional room, meal or photography upgrades unless purchased",
  "Unscheduled sightseeing and additional expenses arising from road closures or weather disruptions, subject to confirmed booking terms"
]
$json$::jsonb,
  $json$
{
  "hotelTier": {
    "label": "Hotel Category",
    "type": "enum",
    "default": "standard",
    "choices": [
      {
        "value": "standard",
        "label": "Standard Hotel",
        "pricePerSeat": 0
      },
      {
        "value": "deluxe",
        "label": "Deluxe Hotel",
        "pricePerSeat": 1800
      },
      {
        "value": "premium",
        "label": "Premium Hotel",
        "pricePerSeat": 3500
      }
    ]
  },
  "mealPlan": {
    "label": "Meal Plan",
    "type": "enum",
    "default": "standard",
    "choices": [
      {
        "value": "standard",
        "label": "Breakfast and Dinner",
        "pricePerSeat": 0
      },
      {
        "value": "plusLunch",
        "label": "Breakfast, Dinner and 3 Lunches",
        "pricePerSeat": 900
      }
    ]
  },
  "photographer": {
    "label": "Travel Photography",
    "type": "boolean",
    "pricePerSeat": 599
  }
}
$json$::jsonb,
  $json$
[
  {
    "url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/6/6b/Mountain_covered_with_snow_manali.jpg/1280px-Mountain_covered_with_snow_manali.jpg",
    "alt": "Snow-covered Manali mountains — Mousumi Choudhury, CC BY-SA 4.0"
  },
  {
    "url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c3/Manali_India_6.jpg/1280px-Manali_India_6.jpg",
    "alt": "Manali mountain landscape — Philip Nalangan, CC BY 4.0"
  },
  {
    "url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/4/43/Manali_mountains_view.jpg/1280px-Manali_mountains_view.jpg",
    "alt": "Mountain view in Manali — Kushavart, CC BY-SA 4.0"
  },
  {
    "url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d6/Manali_in_winter.jpg/1280px-Manali_in_winter.jpg",
    "alt": "Manali in winter — Shivendujha, CC BY-SA 4.0"
  },
  {
    "url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/37/Solang_valley_under_snow%2C_2015_%28edited%29.jpg/1280px-Solang_valley_under_snow%2C_2015_%28edited%29.jpg",
    "alt": "Snow-covered Solang Valley — Bleezebub (original), UnpetitproleX (edit), CC BY-SA 4.0"
  },
  {
    "url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/13/Solang_valley_in_manali.jpg/1280px-Solang_valley_in_manali.jpg",
    "alt": "Solang Valley scenery — TulikaPriyadarshini, CC BY-SA 4.0"
  },
  {
    "url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a8/Hidimba_Devi_Temple_Manali.jpg/1280px-Hidimba_Devi_Temple_Manali.jpg",
    "alt": "Hidimba Devi Temple in Manali — Thelazyworker, CC BY-SA 4.0"
  },
  {
    "url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/6/6d/Old_manali.jpg/1280px-Old_manali.jpg",
    "alt": "Old Manali — Nrr1729, CC BY-SA 4.0"
  },
  {
    "url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/8/80/Mall_road%2C_Manali_01_by_Tanweer.JPG/1280px-Mall_road%2C_Manali_01_by_Tanweer.JPG",
    "alt": "Mall Road in Manali — Tanweer Morshed, CC BY-SA 4.0"
  },
  {
    "url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a6/Beas_River_-_On_the_way_to_Manali%2C_Himachal_Pradesh.jpg/1280px-Beas_River_-_On_the_way_to_Manali%2C_Himachal_Pradesh.jpg",
    "alt": "Beas River en route to Manali — Shijoy M Mathew, CC BY-SA 4.0"
  },
  {
    "url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/6/6d/Kullu_Valley_at_dawn.jpg/1280px-Kullu_Valley_at_dawn.jpg",
    "alt": "Kullu Valley at dawn — UnpetitproleX, CC BY-SA 4.0"
  }
]
$json$::jsonb,
  $json$
[]
$json$::jsonb,
  FALSE
)
ON CONFLICT (slug) DO NOTHING;
