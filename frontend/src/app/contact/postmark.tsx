import { BrandMark } from "@/components/brand-mark";
import styles from "./contact.module.css";

export function Postmark() {
  return (
    <svg viewBox="0 0 510 350" fill="none" className={styles.art} aria-hidden="true">
      <defs>
        <linearGradient id="postmark-lines">
          <stop stopColor="#82e5bd" stopOpacity="0" />
          <stop offset=".28" stopColor="#82e5bd" />
          <stop offset="1" stopColor="#82e5bd" />
        </linearGradient>
        <linearGradient id="fold" x2="0.9" y2="1">
          <stop stopColor="#b6f4da" /><stop offset="1" stopColor="#57bea2" />
        </linearGradient>
        <linearGradient id="paper" x2=".3" y2="1">
          <stop stopColor="#fffff7" /><stop offset="1" stopColor="#cee7d9" />
        </linearGradient>
      </defs>
      <g stroke="url(#postmark-lines)" strokeWidth=".85" opacity=".33">
        {Array.from({ length: 24 }, (_, i) => (
          <path key={i} d={`M-140 ${266+i*5} C70 ${320-i*6} 330 ${-104+i*10} 630 ${62+i*5}`} />
        ))}
      </g>
      <g transform="rotate(-9 243 182)">
        <path d="M102 145 224 54Q239 43 254 54L376 145V290H102Z" fill="#31977d" stroke="#74cdae" />
        <path d="m102 145 137 90 137-90" fill="#155647" />
        <g className={styles.note}>
          <rect x="126" y="84" width="226" height="165" rx="6" fill="url(#paper)" />
          <svg x="207" y="104" width="64" height="64" color="#00675f"><BrandMark /></svg>
          <path d="M173 175H305M196 187H282" stroke="#75a89a" strokeWidth="3" strokeLinecap="round" />
        </g>
        <path d="m102 145 138 87 136-87v134q0 11-11 11H113q-11 0-11-11Z" fill="url(#fold)" />
        <path d="m104 285 120-77q14-9 30 0l120 77q-2 5-10 5H114q-9 0-10-5Z" fill="#aaf4d5" />
        <path d="m104 285 120-77q14-9 30 0l120 77" stroke="#d1ffeb" strokeWidth="1.5" />
      </g>
      <g transform="translate(363 234) rotate(10)" stroke="#9affe0" strokeWidth="1.5">
        <circle r="46" fill="#0b3b34" />
        <circle r="38" strokeDasharray="1 4" strokeWidth="5" />
        <path d="M-22-13H22M-22 13H22M-12-18H12M-12 18H12" />
        <text y="5" fill="#aaffda" stroke="none" textAnchor="middle" fontSize="15" fontWeight="650" letterSpacing="-.5">FastAC</text>
        {[0, 1, 2, 3].map(i => <path key={i} d="M50 0q18-10 36 0t36 0t36 0" transform={`translate(0 ${i*9-13})`} />)}
      </g>
    </svg>
  );
}
