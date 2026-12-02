import { useState } from 'react';
import { LocateFixed } from 'lucide-react';
import { getCurrentAddress } from '../geo.js';

// Small button under an address box. Fills the box with the person's current location; they can still edit it.
export default function UseLocation({ onFill }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const click = async () => {
    setBusy(true);
    setNote('');
    try {
      const { address, exact } = await getCurrentAddress();
      onFill(address);
      if (!exact) setNote('We found your position but not the street name. Please add your area or house number.');
    } catch (err) {
      setNote(err.message || 'Could not get your location. Please type your address.');
    }
    setBusy(false);
  };

  return (
    <div className="use-loc">
      <button type="button" className="link-btn" onClick={click} disabled={busy}>
        <LocateFixed size={15} aria-hidden="true" /> {busy ? 'Finding your location…' : 'Use my current location'}
      </button>
      {note && <span className="use-loc-note" role="status">{note}</span>}
    </div>
  );
}
