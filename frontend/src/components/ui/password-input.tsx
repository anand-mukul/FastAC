"use client";

import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { Input } from "@/components/ui/input";
import { cn } from "cn";

export interface PasswordInputProps
  extends Omit<React.ComponentProps<"input">, "onChange" | "value"> {
  value?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  showStrength?: boolean;
}

export function PasswordInput({
  className,
  value = "",
  onChange,
  showStrength = false,
  ...props
}: PasswordInputProps) {
  const [isVisible, setIsVisible] = useState(false);

  const calculateStrength = (pwd: string) => {
    let score = 0;
    if (pwd.length >= 8) score++;
    if (/[A-Z]/.test(pwd)) score++;
    if (/[0-9]/.test(pwd)) score++;
    if (/[^A-Za-z0-9]/.test(pwd)) score++;
    return score;
  };

  const strength = calculateStrength(String(value));
  const strengthLabels = ["Weak", "Fair", "Good", "Strong"];
  const strengthColors = [
    "bg-red-500",
    "bg-amber-500",
    "bg-blue-500",
    "bg-emerald-500",
  ];

  return (
    <div className="space-y-1.5 w-full">
      <div className="relative">
        <Input
          type={isVisible ? "text" : "password"}
          value={value}
          onChange={onChange}
          className={cn("pr-10 h-10 rounded-xl", className)}
          {...props}
        />
        <button
          type="button"
          onClick={() => setIsVisible(!isVisible)}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition cursor-pointer p-1"
          aria-label={isVisible ? "Hide password" : "Show password"}
        >
          <AnimatePresence mode="wait" initial={false}>
            {isVisible ? (
              <motion.div
                key="visible"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                transition={{ duration: 0.15 }}
              >
                <EyeOff className="w-3.5 h-3.5" />
              </motion.div>
            ) : (
              <motion.div
                key="hidden"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                transition={{ duration: 0.15 }}
              >
                <Eye className="w-3.5 h-3.5" />
              </motion.div>
            )}
          </AnimatePresence>
        </button>
      </div>

      {showStrength && String(value).length > 0 && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="space-y-1 pt-1"
        >
          <div className="flex gap-1.5 h-1">
            {[1, 2, 3, 4].map((step) => (
              <div
                key={step}
                className={cn(
                  "flex-1 rounded-full transition-colors duration-300",
                  strength >= step
                    ? strengthColors[strength - 1]
                    : "bg-muted"
                )}
              />
            ))}
          </div>
          <div className="flex justify-between items-center text-[10px] font-mono text-muted-foreground">
            <span>Password strength:</span>
            <span
              className={cn(
                "font-semibold",
                strength === 1 && "text-red-400",
                strength === 2 && "text-amber-400",
                strength === 3 && "text-blue-400",
                strength === 4 && "text-emerald-400"
              )}
            >
              {strength > 0 ? strengthLabels[strength - 1] : "Too short"}
            </span>
          </div>
        </motion.div>
      )}
    </div>
  );
}

export default PasswordInput;

