// "Use my current location": asks the browser for the position, then turns it into a readable address
// with OpenStreetMap's free Nominatim service (called once per button press, only after the person allows location).

const unique = (list) => list.filter((v, i) => v && list.indexOf(v) === i);

function position() {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject({ message: 'This browser cannot share your location. Please type your address.' });
    if (window.isSecureContext === false) return reject({ message: 'Location works only on a secure (https) page. Please type your address.' });
    navigator.geolocation.getCurrentPosition(resolve, (err) => {
      const msg = err.code === 1
        ? 'Location is blocked. Allow it in your browser settings, or type your address.'
        : err.code === 3
          ? 'Finding your location took too long. Please try again or type your address.'
          : 'Could not find your location. Please type your address.';
      reject({ message: msg });
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  });
}

async function addressFor(lat, lon) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&accept-language=en&lat=${lat}&lon=${lon}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('lookup failed');
  const d = await res.json();
  const a = d.address || {};
  const line = unique([
    a.house_number, a.road, a.neighbourhood || a.suburb || a.city_district,
    a.city || a.town || a.village || a.county, a.state, a.postcode,
  ]).join(', ');
  return line || d.display_name || '';
}

// Resolves { address, exact }: exact=false means only coordinates were found, so the person should add the area themselves.
export async function getCurrentAddress() {
  const pos = await position();
  const { latitude: lat, longitude: lon } = pos.coords;
  try {
    const address = await addressFor(lat, lon);
    if (address) return { address, exact: true };
  } catch { /* fall through to coordinates */ }
  return { address: `Current location (${lat.toFixed(5)}, ${lon.toFixed(5)})`, exact: false };
}
