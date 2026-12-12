import { Select } from "@base-ui/react/select";
import { CaretDownIcon, CheckIcon } from "@phosphor-icons/react";
import { Children, isValidElement, type AriaAttributes, type ReactNode } from "react";
import { usePopupContainer } from "./popup-container";
import "./choice-select.css";

type Option = { value: string; label: ReactNode; detail?: string; disabled?: boolean };
type OptionProps = { value?: string | number; disabled?: boolean; "data-detail"?: string; children?: ReactNode };

export function ChoiceSelect({ value, defaultValue, disabled, required, name, onValueChange, children, className, compact, ...aria }: {
  value?: string | number; defaultValue?: string | number; onValueChange?: (value: string) => void;
  name?: string; required?: boolean; disabled?: boolean; className?: string; compact?: boolean; children: ReactNode;
} & Pick<AriaAttributes, "aria-label" | "aria-labelledby" | "aria-describedby">) {
  const items = Children.toArray(children).flatMap<Option>(child => {
    if (!isValidElement<OptionProps>(child) || child.type !== "option") return [];
    const { value, children: label, disabled, "data-detail": detail } = child.props;
    return [{ value: String(value ?? label ?? ""), label, detail, disabled }];
  });
  const { anchor, container } = usePopupContainer();
  const initial = defaultValue === undefined ? items.find(item => !item.disabled)?.value ?? null : String(defaultValue);
  return <Select.Root<string> modal={false} highlightItemOnHover={false} name={name} required={required} disabled={disabled} items={items}
    value={value === undefined ? undefined : String(value)} defaultValue={initial}
    onValueChange={next => { if (next !== null) onValueChange?.(next); }}>
    <Select.Trigger ref={anchor} type="button" className={className ? `choice-select ${className}` : "choice-select"} data-compact={compact || undefined} {...aria}>
      <Select.Value className="choice-select-value">
        {selected => {
          const item = items.find(option => option.value === selected);
          return <><span>{item?.label ?? "Choose an option"}</span>{item?.detail && <small>{item.detail}</small>}</>;
        }}
      </Select.Value>
      <Select.Icon className="choice-select-caret"><CaretDownIcon weight="bold" /></Select.Icon>
    </Select.Trigger>
    <Select.Portal container={container}>
      <Select.Positioner className="choice-select-positioner" align="start" sideOffset={4} collisionPadding={8} collisionBoundary={container} positionMethod="fixed" alignItemWithTrigger={false}>
        <Select.Popup className="choice-select-popup" data-slot="choice-select-popup">
          <Select.List className="choice-select-list">
            {items.map(item => <Select.Item key={item.value} value={item.value} disabled={item.disabled} className="choice-select-option">
              <Select.ItemText>{item.label}</Select.ItemText>
              {item.detail && <small>{item.detail}</small>}
              <span className="choice-select-check"><Select.ItemIndicator><CheckIcon weight="bold" /></Select.ItemIndicator></span>
            </Select.Item>)}
          </Select.List>
        </Select.Popup>
      </Select.Positioner>
    </Select.Portal>
  </Select.Root>;
}
