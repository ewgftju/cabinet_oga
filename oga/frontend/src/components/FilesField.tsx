import { useRef } from "react";
import { useCabinet } from "../context";
import { sizeText } from "../format";
import { Icon } from "../icons";

/** Вложения формы: кнопка выбора и список выбранных файлов с удалением — вместо поля браузера «Файл не выбран». */
export function FilesField({ label, files, onChange, disabled, required }: {
  label: string; files: File[]; onChange: (files: File[]) => void; disabled?: boolean; required?: boolean;
}) {
  const { t } = useCabinet();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="files-field" role="group" aria-label={label}>
      <span>{label}{required && <b aria-hidden="true">*</b>} <small>{t.attachmentsHint}</small></span>
      <input ref={input} type="file" multiple hidden onChange={(e) => {
        onChange([...files, ...Array.from(e.target.files ?? [])]);
        e.target.value = "";
      }} />
      <button type="button" className="button outline" disabled={disabled} onClick={() => input.current?.click()}>
        <Icon name="attachment" size={16} />{t.chooseFiles}
      </button>
      {files.length > 0 && (
        <ul className="file-cards">
          {files.map((file, index) => (
            <li key={`${file.name}-${index}`} className="file-card">
              <Icon name="file" size={18} />
              <span>{file.name}<small>{sizeText(file.size)}</small></span>
              <button type="button" className="button outline" disabled={disabled} aria-label={`${t.removeFile}: ${file.name}`}
                onClick={() => onChange(files.filter((_, i) => i !== index))}>
                <Icon name="close" size={15} />{t.removeFile}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
