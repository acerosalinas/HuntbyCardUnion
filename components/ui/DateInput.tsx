"use client";

import { InputHTMLAttributes, forwardRef } from "react";
import { Input } from "@/components/ui/Input";

/** A date field whose calendar opens when you click anywhere on it (browsers normally open it only from the small icon). */
export const DateInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type">>(({ onClick, ...props }, ref) => (
  <Input
    ref={ref}
    type="date"
    onClick={(e) => {
      onClick?.(e);
      try {
        e.currentTarget.showPicker?.();
      } catch {
        // Some browsers refuse showPicker() (older versions, or without a user gesture): the native field still works by typing or via its icon.
      }
    }}
    {...props}
  />
));
DateInput.displayName = "DateInput";
