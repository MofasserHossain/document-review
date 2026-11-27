'use client';

import { Select } from 'radix-ui';

import { cn } from '@/lib/utils';

export function SelectField({
  id,
  value,
  onValueChange,
  options,
  className,
}: {
  id: string;
  value?: string;
  onValueChange?: (value: string) => void;
  options: readonly { value: string; label: string }[];
  className?: string;
}) {
  return (
    <Select.Root value={value} onValueChange={onValueChange}>
      <Select.Trigger
        id={id}
        className={cn(
          'flex h-9 min-w-36 items-center justify-between gap-3 rounded-md border bg-white px-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
      >
        <Select.Value />
        <Select.Icon className="text-muted-foreground" aria-hidden>
          ⌄
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={5}
          className="z-50 min-w-[var(--radix-select-trigger-width)] rounded-md border bg-white p-1 text-foreground shadow-lg"
        >
          <Select.Viewport>
            {options.map((option) => (
              <Select.Item
                key={option.value}
                value={option.value}
                className="relative flex cursor-default items-center rounded-sm py-2 pr-8 pl-3 text-sm outline-none select-none data-highlighted:bg-muted"
              >
                <Select.ItemText>{option.label}</Select.ItemText>
                <Select.ItemIndicator className="absolute right-3 text-primary">
                  ✓
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
