import React, { useEffect, useRef, useState } from "react";
import { IconCheck, IconChevronDown } from "./Icons";

export interface SelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface CustomSelectProps {
  value: string;
  options: SelectOption[];
  onChange: (nextValue: string) => void;
  placeholder?: string;
  title?: string;
  direction?: "up" | "down";
  minWidth?: number;
  maxWidth?: number;
}

/**
 * Custom dark-styled dropdown menu replacing native `<select>` / `<option>`
 * so Ubuntu WebKitGTK never renders white GTK combo boxes or unstyled menus.
 */
export const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  options,
  onChange,
  placeholder = "Select…",
  title,
  direction = "up",
  minWidth = 120,
  maxWidth = 220,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = options.find((o) => o.value === value);
  const displayLabel = selectedOption ? selectedOption.label : placeholder;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="cselect-root"
      style={{ minWidth, maxWidth }}
      title={title}
    >
      <button
        type="button"
        className={`cselect-trigger ${open ? "open" : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <span className="cselect-trigger-label">{displayLabel}</span>
        <IconChevronDown size={13} className="cselect-chevron" />
      </button>

      {open && (
        <div
          className={`cselect-menu ${direction === "up" ? "cselect-menu-up" : "cselect-menu-down"}`}
          onClick={(e) => e.stopPropagation()}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value || "__empty__"}
                type="button"
                className={`cselect-option ${isSelected ? "selected" : ""}`}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <div className="cselect-option-text">
                  <span className="cselect-option-label">{opt.label}</span>
                  {opt.sublabel && (
                    <span className="cselect-option-sub">{opt.sublabel}</span>
                  )}
                </div>
                {isSelected && (
                  <span className="cselect-check">
                    <IconCheck size={13} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
