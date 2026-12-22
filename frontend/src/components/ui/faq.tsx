import type { ReactNode } from "react";
import Link from "next/link";
import { Minus, Plus } from "lucide-react";
import { editorial } from "@/components/public/editorial";
import styles from "./faq.module.css";

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
  action?: ReactNode;
}

export function Faq({ items, title = "Common" }: { items: FaqItem[]; title?: string }) {
  return (
    <section id="faq" aria-labelledby="faq-heading" className={styles.section}>
      <div className={styles.layout}>
        <h2 id="faq-heading">{title} <em className={editorial.className}>questions</em></h2>
        <div className={styles.list}>
          {items.map(({ id, question, answer, action }) => (
            <details key={id}>
              <summary>
                {question}
                <Plus aria-hidden size={19} strokeWidth={1.6} />
                <Minus aria-hidden size={19} strokeWidth={1.6} />
              </summary>
              <div className={styles.answer}>
                <p>{answer}</p>
                {action}
              </div>
            </details>
          ))}
        </div>
        <p className={styles.support}>
          Still need help? <Link href="/contact">Contact support</Link>
        </p>
      </div>
    </section>
  );
}
