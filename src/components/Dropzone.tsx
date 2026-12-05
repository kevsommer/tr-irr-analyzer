import { useRef, useState } from 'react';

interface Props {
  onFiles: (files: { name: string; text: string }[]) => void;
  big?: boolean;
  label?: string;
  accept?: string;
  multiple?: boolean;
}

async function readAll(list: FileList | File[]) {
  return Promise.all([...list].map(async (f) => ({ name: f.name, text: await f.text() })));
}

export function Dropzone({ onFiles, big, label, accept = '.csv,text/csv,text/plain', multiple = true }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const handle = async (list: FileList | null) => {
    if (list?.length) onFiles(await readAll(list));
    if (input.current) input.current.value = '';
  };
  return (
    <div
      className={`dropzone ${big ? 'big' : 'small'} ${over ? 'over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        handle(e.dataTransfer.files);
      }}
      onClick={() => input.current?.click()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
    >
      <input ref={input} type="file" accept={accept} multiple={multiple} hidden onChange={(e) => handle(e.target.files)} />
      {big ? (
        <>
          <svg width="36" height="36" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="currentColor" d="M19 15v4H5v-4H3v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4h-2ZM11 4.8V16h2V4.8l3.6 3.6L18 7l-6-6-6 6 1.4 1.4L11 4.8Z" />
          </svg>
          <strong>Drop your Trade Republic CSV export here</strong>
          <span className="muted small">or click to choose · several overlapping exports are fine — duplicates are removed</span>
        </>
      ) : (
        <span>{label ?? 'Upload'}</span>
      )}
    </div>
  );
}
