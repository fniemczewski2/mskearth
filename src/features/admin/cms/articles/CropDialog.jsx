import { useEffect, useId, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import Cropper from 'react-easy-crop';
import 'react-easy-crop/react-easy-crop.css';

export const ASPECTS = [
  { id: 'free', label: 'Dowolne', value: null },
  { id: '16:9', label: '16:9 (artykuł)', value: 16 / 9 },
  { id: '1.91:1', label: '1,91:1 (podgląd w mediach społ.)', value: 1.91 },
  { id: '4:3', label: '4:3', value: 4 / 3 },
  { id: '1:1', label: '1:1', value: 1 },
  { id: '4:5', label: '4:5 (pionowy)', value: 4 / 5 },
];

/**
 * Okno kadrowania (react-easy-crop). Zwraca obszar w pikselach oryginalu;
 * sam plik powstaje dopiero przy zapisie artykulu (jedno kodowanie obrazu).
 */
export default function CropDialog({ imageUrl, initial, title, onApply, onCancel }) {
  const ref = useRef(null);
  const titleId = useId();
  const zoomId = useId();
  const [aspectId, setAspectId] = useState(initial?.aspectId ?? 'free');
  const [crop, setCrop] = useState(initial?.position ?? { x: 0, y: 0 });
  const [zoom, setZoom] = useState(initial?.zoom ?? 1);
  const [area, setArea] = useState(null);
  const [mediaSize, setMediaSize] = useState(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open && typeof dialog.showModal === 'function') dialog.showModal();
  }, []);

  const aspect = ASPECTS.find((a) => a.id === aspectId)?.value;
  // "Dowolne" = proporcje oryginalu; react-easy-crop wymaga liczby.
  const effectiveAspect = aspect ?? (mediaSize ? mediaSize.naturalWidth / mediaSize.naturalHeight : 4 / 3);

  return (
    <dialog
      ref={ref}
      className="overlay-dialog cms-cropDialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <div className="overlay-content cms-cropContent">
        <h2 id={titleId} className="cms-heading">
          {title}
        </h2>

        <div className="cms-cropArea">
          <Cropper
            image={imageUrl}
            crop={crop}
            zoom={zoom}
            aspect={effectiveAspect}
            minZoom={1}
            maxZoom={4}
            zoomSpeed={0.2}
            restrictPosition
            disableAutomaticStylesInjection
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={(_, pixels) => setArea(pixels)}
            onMediaLoaded={setMediaSize}
            cropperProps={{
              role: 'group',
              'aria-roledescription': 'kadr',
              'aria-label': 'Obszar kadru. Strzałki przesuwają kadr.',
            }}
            mediaProps={{ alt: '' }}
          />
        </div>

        <fieldset className="cms-fieldset">
          <legend className="cms-label">Proporcje</legend>
          <div className="cms-radioRow">
            {ASPECTS.map((a) => (
              <label key={a.id} className="cms-check">
                <input
                  type="radio"
                  name={`${titleId}-aspect`}
                  value={a.id}
                  checked={aspectId === a.id}
                  onChange={() => setAspectId(a.id)}
                />
                {a.label}
              </label>
            ))}
          </div>
        </fieldset>

        <label className="cms-labelWrap" htmlFor={zoomId}>
          <span className="cms-label">Powiększenie: {Math.round(zoom * 100)}%</span>
          <input
            id={zoomId}
            type="range"
            min={1}
            max={4}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
          />
        </label>

        <p className="cms-helperXs">
          Kadr przesuwasz myszą, palcem albo strzałkami, gdy obszar kadru ma fokus. Plik zostanie przycięty
          przy zapisie artykułu.
        </p>

        <div className="cms-formActions">
          <button type="button" className="cms-btn" onClick={onCancel}>
            Anuluj
          </button>
          {initial && (
            <button type="button" className="cms-btn" onClick={() => onApply(null)}>
              Bez kadrowania
            </button>
          )}
          <button
            type="button"
            className="cms-btnPrimary"
            disabled={!area}
            onClick={() => onApply({ area, aspectId, position: crop, zoom })}
          >
            Zastosuj kadr
          </button>
        </div>
      </div>
    </dialog>
  );
}

CropDialog.propTypes = {
  imageUrl: PropTypes.string.isRequired,
  initial: PropTypes.shape({
    aspectId: PropTypes.string,
    position: PropTypes.shape({ x: PropTypes.number, y: PropTypes.number }),
    zoom: PropTypes.number,
  }),
  title: PropTypes.string.isRequired,
  onApply: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
};
