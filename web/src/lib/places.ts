// Approximate map positions for Nigerian places, used when the courier has
// not sent exact coordinates. City-level only: never a street.

type LatLng = { lat: number; lng: number };

const PLACES: Record<string, LatLng> = {
  // Lagos areas and markets
  'lagos': { lat: 6.5244, lng: 3.3792 }, 'lagos island': { lat: 6.4549, lng: 3.3935 }, 'balogun': { lat: 6.4561, lng: 3.3878 },
  'idumota': { lat: 6.4608, lng: 3.3869 }, 'trade fair': { lat: 6.4669, lng: 3.2614 }, 'computer village': { lat: 6.5965, lng: 3.3421 },
  'ikeja': { lat: 6.6018, lng: 3.3515 }, 'yaba': { lat: 6.5095, lng: 3.3711 }, 'surulere': { lat: 6.4969, lng: 3.3550 },
  'lekki': { lat: 6.4698, lng: 3.5852 }, 'ajah': { lat: 6.4672, lng: 3.5734 }, 'victoria island': { lat: 6.4281, lng: 3.4219 },
  'ikoyi': { lat: 6.4549, lng: 3.4368 }, 'ikorodu': { lat: 6.6194, lng: 3.5105 }, 'festac': { lat: 6.4667, lng: 3.2833 },
  'oshodi': { lat: 6.5550, lng: 3.3436 }, 'mushin': { lat: 6.5333, lng: 3.3500 }, 'agege': { lat: 6.6180, lng: 3.3209 },
  'ojota': { lat: 6.5833, lng: 3.3833 }, 'apapa': { lat: 6.4489, lng: 3.3594 }, 'gbagada': { lat: 6.5546, lng: 3.3878 },
  'magodo': { lat: 6.6167, lng: 3.3833 }, 'ojo': { lat: 6.4581, lng: 3.1686 }, 'badagry': { lat: 6.4150, lng: 2.8813 },
  'epe': { lat: 6.5841, lng: 3.9834 }, 'alaba': { lat: 6.4650, lng: 3.1890 },
  // State capitals and big cities
  'abuja': { lat: 9.0765, lng: 7.3986 }, 'abuja (fct)': { lat: 9.0765, lng: 7.3986 }, 'fct': { lat: 9.0765, lng: 7.3986 },
  'ibadan': { lat: 7.3775, lng: 3.9470 }, 'oyo': { lat: 7.8526, lng: 3.9312 }, 'abeokuta': { lat: 7.1475, lng: 3.3619 }, 'ogun': { lat: 7.1475, lng: 3.3619 },
  'onitsha': { lat: 6.1413, lng: 6.8029 }, 'anambra': { lat: 6.2104, lng: 7.0670 }, 'awka': { lat: 6.2104, lng: 7.0670 }, 'nnewi': { lat: 6.0177, lng: 6.9133 },
  'aba': { lat: 5.1066, lng: 7.3667 }, 'abia': { lat: 5.5320, lng: 7.4860 }, 'umuahia': { lat: 5.5320, lng: 7.4860 },
  'port harcourt': { lat: 4.8156, lng: 7.0498 }, 'rivers': { lat: 4.8156, lng: 7.0498 }, 'kano': { lat: 12.0022, lng: 8.5920 },
  'kaduna': { lat: 10.5105, lng: 7.4165 }, 'enugu': { lat: 6.5244, lng: 7.5086 }, 'benin': { lat: 6.3350, lng: 5.6037 }, 'edo': { lat: 6.3350, lng: 5.6037 },
  'warri': { lat: 5.5167, lng: 5.7500 }, 'delta': { lat: 6.2059, lng: 6.6959 }, 'asaba': { lat: 6.2059, lng: 6.6959 },
  'owerri': { lat: 5.4836, lng: 7.0333 }, 'imo': { lat: 5.4836, lng: 7.0333 }, 'calabar': { lat: 4.9757, lng: 8.3417 }, 'cross river': { lat: 4.9757, lng: 8.3417 },
  'uyo': { lat: 5.0377, lng: 7.9128 }, 'akwa ibom': { lat: 5.0377, lng: 7.9128 }, 'jos': { lat: 9.8965, lng: 8.8583 }, 'plateau': { lat: 9.8965, lng: 8.8583 },
  'ilorin': { lat: 8.4966, lng: 4.5421 }, 'kwara': { lat: 8.4966, lng: 4.5421 }, 'osogbo': { lat: 7.7827, lng: 4.5418 }, 'osun': { lat: 7.7827, lng: 4.5418 },
  'akure': { lat: 7.2571, lng: 5.2058 }, 'ondo': { lat: 7.2571, lng: 5.2058 }, 'ado ekiti': { lat: 7.6211, lng: 5.2214 }, 'ekiti': { lat: 7.6211, lng: 5.2214 },
  'lokoja': { lat: 7.8023, lng: 6.7333 }, 'kogi': { lat: 7.8023, lng: 6.7333 }, 'makurdi': { lat: 7.7337, lng: 8.5214 }, 'benue': { lat: 7.7337, lng: 8.5214 },
  'abakaliki': { lat: 6.3249, lng: 8.1137 }, 'ebonyi': { lat: 6.3249, lng: 8.1137 }, 'yenagoa': { lat: 4.9267, lng: 6.2676 }, 'bayelsa': { lat: 4.9267, lng: 6.2676 },
  'lafia': { lat: 8.4939, lng: 8.5157 }, 'nasarawa': { lat: 8.4939, lng: 8.5157 }, 'minna': { lat: 9.6139, lng: 6.5569 }, 'niger': { lat: 9.6139, lng: 6.5569 },
  'sokoto': { lat: 13.0059, lng: 5.2476 }, 'katsina': { lat: 12.9908, lng: 7.6018 }, 'maiduguri': { lat: 11.8333, lng: 13.1500 }, 'borno': { lat: 11.8333, lng: 13.1500 },
  'yola': { lat: 9.2035, lng: 12.4954 }, 'adamawa': { lat: 9.2035, lng: 12.4954 }, 'bauchi': { lat: 10.3158, lng: 9.8442 }, 'gombe': { lat: 10.2897, lng: 11.1673 },
  'jalingo': { lat: 8.8937, lng: 11.3596 }, 'taraba': { lat: 8.8937, lng: 11.3596 }, 'dutse': { lat: 11.7562, lng: 9.3388 }, 'jigawa': { lat: 11.7562, lng: 9.3388 },
  'birnin kebbi': { lat: 12.4539, lng: 4.1975 }, 'kebbi': { lat: 12.4539, lng: 4.1975 }, 'gusau': { lat: 12.1704, lng: 6.6641 }, 'zamfara': { lat: 12.1704, lng: 6.6641 },
  'damaturu': { lat: 11.7470, lng: 11.9608 }, 'yobe': { lat: 11.7470, lng: 11.9608 },
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z ()]/g, ' ').replace(/\s+/g, ' ').trim();

/** Best guess for a place name such as "Ikeja", "Balogun, Lagos Island" or "Oyo". */
export function placeOf(...names: (string | null | undefined)[]): LatLng | null {
  for (const raw of names) {
    if (!raw) continue;
    const n = norm(raw);
    if (PLACES[n]) return PLACES[n];
    // Try each part: "Balogun, Lagos Island" -> "balogun"
    for (const part of raw.split(/[,/·-]/).map(norm).filter(Boolean)) if (PLACES[part]) return PLACES[part];
    const hit = Object.keys(PLACES).filter((k) => n.includes(k)).sort((a, b) => b.length - a.length)[0];
    if (hit) return PLACES[hit];
  }
  return null;
}

/** Where along the trip an order is, by its step, when the courier has not said exactly. */
export const PROGRESS: Record<string, number> = { paid: 0, packaged: 0, dispatched: 0.45, arrived: 0.85, delivered: 1 };
export const along = (a: LatLng, b: LatLng, t: number): LatLng => ({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });
