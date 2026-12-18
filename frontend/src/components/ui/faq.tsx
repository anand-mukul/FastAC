"use client";

import React from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { cn } from "@/lib/utils";

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
  category?: string;
}

export interface FaqProps {
  items: FaqItem[];
  className?: string;
  defaultOpenId?: string;
}

export function Faq({ items, className, defaultOpenId }: FaqProps) {
  return (
    <Accordion
      multiple={false}
      defaultValue={defaultOpenId ? [defaultOpenId] : []}
      className={cn(
        "rounded-none border-x-0 border-y border-zinc-800/80 divide-y divide-zinc-800/80 bg-transparent",
        className
      )}
      data-slot="faq"
    >
      {items.map((item) => (
        <AccordionItem
          key={item.id}
          value={item.id}
          className="border-b-0 data-open:bg-transparent"
        >
          <AccordionTrigger className="py-5 px-0 hover:no-underline group cursor-pointer items-center">
            <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 text-left">
              {item.category && (
                <span className="text-xs font-mono text-zinc-500 shrink-0 w-24">
                  {item.category}
                </span>
              )}
              <span className="text-sm font-medium text-zinc-200 group-hover:text-white transition-colors">
                {item.question}
              </span>
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-0">
            <div className="pb-5 text-[13px] text-zinc-400 leading-relaxed max-w-3xl sm:pl-28">
              {item.answer}
            </div>
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
