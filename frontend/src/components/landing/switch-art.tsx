import { useId, type CSSProperties } from "react";
import styles from "./switch-art.module.css";

export function SwitchArt() {
  const id = useId().replaceAll(":", "");
  const part = (name: string) => id + name;
  const paint = (name: string) => "url(#" + part(name) + ")";
  const face =
    "M-156 -11 Q-175 0 -156 11 L-19 90 Q0 101 19 90 L156 11 Q175 0 156 -11 L19 -90 Q0 -101 -19 -90Z";
  return (
    <svg
      className={styles.mechanism}
      viewBox="0 0 640 570"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <path id={part("face")} d={face} />
        <clipPath id={part("socket")}>
          <path d="M-60-165H60V-39Q0 6-60-39Z" />
        </clipPath>
        <pattern
          id={part("grid")}
          patternUnits="userSpaceOnUse"
          width="84"
          height="48"
        >
          <path
            stroke="#90d1b9"
            strokeOpacity=".17"
            strokeWidth=".7"
            d="M0 0L84 48M0 48L84 0"
          />
        </pattern>
        <pattern
          id={part("gridLitBloom")}
          patternUnits="userSpaceOnUse"
          width="84"
          height="48"
        >
          <path
            stroke="#5ef2c8"
            strokeOpacity=".34"
            strokeWidth="4.4"
            d="M0 0L84 48M0 48L84 0"
          />
        </pattern>
        <pattern
          id={part("gridLitSurface")}
          patternUnits="userSpaceOnUse"
          width="84"
          height="48"
        >
          <path
            stroke="#8ef7d6"
            strokeOpacity=".78"
            strokeWidth="1.2"
            d="M0 0L84 48M0 48L84 0"
          />
        </pattern>
        <pattern
          id={part("gridLit")}
          patternUnits="userSpaceOnUse"
          width="84"
          height="48"
        >
          <path
            stroke="#e4fff3"
            strokeOpacity="1"
            strokeWidth="1.7"
            d="M0 0L84 48M0 48L84 0"
          />
        </pattern>
        <radialGradient id={part("waveFillGrad")} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
          <stop offset="72%" stopColor="#ffffff" stopOpacity="1" />
          <stop offset="88%" stopColor="#b8b8b8" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={part("waveCrestGrad")} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#000000" stopOpacity="0" />
          <stop offset="56%" stopColor="#000000" stopOpacity="0" />
          <stop offset="76%" stopColor="#d0d0d0" stopOpacity="0.82" />
          <stop offset="84%" stopColor="#ffffff" stopOpacity="1" />
          <stop offset="93%" stopColor="#a0a0a0" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
        <mask
          id={part("gridFillMask")}
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="640"
          height="570"
        >
          <rect x="0" y="0" width="640" height="570" fill="#000000" />
          <ellipse
            data-grid-fill-wave=""
            cx="320"
            cy="405"
            rx="120"
            ry="69"
            fill={paint("waveFillGrad")}
          />
        </mask>
        <mask
          id={part("gridWaveMask")}
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="640"
          height="570"
        >
          <rect x="0" y="0" width="640" height="570" fill="#000000" />
          <ellipse
            data-grid-wave=""
            cx="320"
            cy="405"
            rx="120"
            ry="69"
            fill={paint("waveCrestGrad")}
          />
        </mask>
        <linearGradient
          id={part("edgeGradX")}
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1="0"
          x2="640"
          y2="0"
        >
          <stop offset="0%" stopColor="#000000" />
          <stop offset="6%" stopColor="#1f1f1f" />
          <stop offset="13%" stopColor="#7a7a7a" />
          <stop offset="20%" stopColor="#d6d6d6" />
          <stop offset="26%" stopColor="#ffffff" />
          <stop offset="74%" stopColor="#ffffff" />
          <stop offset="80%" stopColor="#d6d6d6" />
          <stop offset="87%" stopColor="#7a7a7a" />
          <stop offset="94%" stopColor="#1f1f1f" />
          <stop offset="100%" stopColor="#000000" />
        </linearGradient>
        <linearGradient
          id={part("edgeGradY")}
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1="0"
          x2="0"
          y2="570"
        >
          <stop offset="0%" stopColor="#000000" />
          <stop offset="6%" stopColor="#1f1f1f" />
          <stop offset="13%" stopColor="#7a7a7a" />
          <stop offset="20%" stopColor="#d6d6d6" />
          <stop offset="26%" stopColor="#ffffff" />
          <stop offset="74%" stopColor="#ffffff" />
          <stop offset="80%" stopColor="#d6d6d6" />
          <stop offset="87%" stopColor="#7a7a7a" />
          <stop offset="94%" stopColor="#1f1f1f" />
          <stop offset="100%" stopColor="#000000" />
        </linearGradient>
        <mask
          id={part("gridEdgeX")}
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="640"
          height="570"
        >
          <rect x="0" y="0" width="640" height="570" fill={paint("edgeGradX")} />
        </mask>
        <mask
          id={part("gridEdgeY")}
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="640"
          height="570"
        >
          <rect x="0" y="0" width="640" height="570" fill={paint("edgeGradY")} />
        </mask>
        <pattern
          id={part("grain")}
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="1" cy="1" r=".63" fill="#001d19" opacity=".28" />
          <circle cx="3.5" cy="3.5" r=".64" fill="#fff" opacity=".45" />
        </pattern>
        <pattern
          id={part("hatch")}
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
        >
          <path d="M1 0V5" stroke="#9dfad8" strokeOpacity=".48" />
        </pattern>
        <g id={part("plate")}>
          <path
            d="M-209 0v17q0 7 12 14L-22 132q22 12 44 0L197 31q12-7 12-14V0"
            fill="#0a302a"
            stroke="#5a9986"
          />
          <path d="M0 116v22q11 0 22-6L197 31q12-7 12-14V0" fill="#09211e" />
          <path
            d="M-209 0v17q0 7 12 14L-22 132q22 12 44 0L197 31q12-7 12-14V0"
            fill={paint("hatch")}
            stroke="#77b69f"
          />
          <path
            d="M-197 -14Q-221 0 -197 14L-22 115Q0 128 22 115L197 14Q221 0 197-14L22-115Q0-128-22-115Z"
            fill="#133c33"
            stroke="#a1dfc8"
            strokeWidth="1.6"
          />
          <path
            d="M-189 -9Q-204 0 -189 9L-15 109Q0 118 15 109L189 9Q204 0 189-9L15-109Q0-118-15-109Z"
            stroke="#629884"
          />
          {[
            [168, 0],
            [-168, 0],
          ].map(([x, y]) => (
            <g key={x + ":" + y} transform={`translate(${x} ${y})`}>
              <ellipse rx="10" ry="5.7" fill="#041916" stroke="#71b69f" />
              <path d="M-6 2L6-2" stroke="#86bbaa" strokeWidth="2" />
            </g>
          ))}
        </g>
        <g id={part("post")}>
          <path d="M-8 0v-31h16V0q-8 8-16 0" fill="#ce8747" stroke="#ffc590" />
          <path d="M-5-30V1" stroke="#ffe39c" strokeWidth="3" />
          <ellipse cy="-30" rx="8" ry="4" fill="#ffe7ae" />
        </g>
      </defs>
      <g data-grid="" mask={paint("gridEdgeX")}>
        <g mask={paint("gridEdgeY")}>
          <path d="M0 0H640V570H0Z" fill={paint("grid")} />
          <path
            data-grid-fill=""
            d="M0 0H640V570H0Z"
            fill={paint("gridLitSurface")}
            mask={paint("gridFillMask")}
            opacity="0"
          />
          <g data-grid-lit="" mask={paint("gridWaveMask")} opacity="0">
            <path d="M0 0H640V570H0Z" fill={paint("gridLitBloom")} />
            <path d="M0 0H640V570H0Z" fill={paint("gridLit")} />
          </g>
        </g>
      </g>
      <g data-machine="">
        <g transform="translate(320 405)">
          <use href={"#" + part("plate")} />
          {[
            [0, 96],
            [0, -96],
          ].map(([x, y]) => (
            <g key={x + ":" + y} transform={`translate(${x} ${y})`}>
              <ellipse rx="10" ry="5.7" fill="#041916" stroke="#71b69f" />
              <path d="M-6 2L6-2" stroke="#86bbaa" strokeWidth="2" />
            </g>
          ))}
          <g
            transform="matrix(.866 .5 -.866 .5 0 0)"
            stroke="#70c7ab"
            strokeWidth="1.3"
          >
            {[0, 90, 180, 270].map((angle) => (
              <g key={angle} transform={`rotate(${angle})`}>
                <path d="M-80-42h-16l-16-16v-17M-80-24h-20l-12-12M-80 8h-32M-80 30h-15l-17 17v16" />
                {[
                  "M-80-42h-16l-16-16v-17",
                  "M-80-24h-20l-12-12",
                  "M-80 8h-32",
                  "M-80 30h-15l-17 17v16",
                ].map((d, idx) => (
                  <g key={idx}>
                    <path
                      data-pulse-bloom=""
                      pathLength="1"
                      strokeDasharray="0.46 2"
                      strokeDashoffset="0.5"
                      opacity="0"
                      stroke="#5ef2c8"
                      strokeOpacity="0.58"
                      strokeWidth="7.5"
                      strokeLinecap="round"
                      d={d}
                    />
                    <path
                      data-pulse=""
                      pathLength="1"
                      strokeDasharray="0.46 2"
                      strokeDashoffset="0.5"
                      opacity="0"
                      stroke="#eafff5"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      d={d}
                    />
                  </g>
                ))}
                {[
                  [112, 75],
                  [112, 36],
                  [112, -8],
                  [112, -63],
                ].map(([x, y]) => (
                  <g key={y}>
                    <circle cx={-x} cy={-y} r={3.5} fill="#e8c488" />
                    <circle
                      data-via=""
                      cx={-x}
                      cy={-y}
                      r={7}
                      stroke="#c9ffe0"
                      strokeWidth="2"
                      fill="none"
                      opacity="0"
                    />
                  </g>
                ))}
              </g>
            ))}
            <rect
              x="-89"
              y="-89"
              width="178"
              height="178"
              rx="8"
              fill="#092822"
            />
          </g>
          {(() => {
            const x1 = -102;
            const x2 = -66;
            const rim = (x: number) => 14 + ((x + 197) * 101) / 175;
            const upper = `M${x1} ${rim(x1) + 5.4}L${x2} ${rim(x2) + 5.4}`;
            const lower = `M${x1} ${rim(x1) + 10.8}L${x2} ${rim(x2) + 10.8}`;
            return (
              <g strokeLinecap="round">
                <path d={`${upper}${lower}`} stroke="#041512" strokeWidth="3.6" />
                <path d={`${upper}${lower}`} stroke="#a3fada" strokeWidth="1.6" />
                <path
                  data-bus=""
                  pathLength="1"
                  strokeDasharray="0.45 2"
                  strokeDashoffset="0.5"
                  opacity="0"
                  d={upper}
                  stroke="#eafff5"
                  strokeWidth="2.2"
                />
                <path
                  data-bus=""
                  pathLength="1"
                  strokeDasharray="0.45 2"
                  strokeDashoffset="0.5"
                  opacity="0"
                  d={lower}
                  stroke="#eafff5"
                  strokeWidth="2.2"
                />
              </g>
            );
          })()}
          {/* 3D edge-connector pins flush with the isometric PCB side wall */}
          {[70, 86, 102].map((x) => {
            const y = 115 - ((x - 22) * 101) / 175 + 1.2;
            const w = 9;
            const dy = (-w * 101) / 175;
            const h = 8.5;
            const ex = 2.2;
            const ey = (ex * 101) / 175;
            const top = `M${x} ${y}L${x + w} ${y + dy}L${x + w + ex} ${y + dy + ey}L${x + ex} ${y + ey}Z`;
            const left = `M${x} ${y}L${x + ex} ${y + ey}V${y + ey + h}L${x} ${y + h}Z`;
            const front = `M${x + ex} ${y + ey}L${x + w + ex} ${y + dy + ey}V${y + dy + ey + h}L${x + ex} ${y + ey + h}Z`;
            const shadow = `M${x + 0.4} ${y + h}L${x + ex} ${y + ey + h}L${x + w + ex} ${y + dy + ey + h}V${y + dy + ey + h + 1.8}L${x + ex} ${y + ey + h + 1.8}L${x + 0.4} ${y + h + 1.4}Z`;
            return (
              <g key={x}>
                <path d={shadow} fill="#041512" opacity=".72" />
                <path
                  d={left}
                  fill="#f2b26e"
                  stroke="#ffdca8"
                  strokeWidth=".55"
                  strokeLinejoin="round"
                />
                <path
                  d={front}
                  fill="#ce8747"
                  stroke="#8b5222"
                  strokeWidth=".6"
                  strokeLinejoin="round"
                />
                <path
                  d={top}
                  fill="#ffe7ae"
                  stroke="#fff3cf"
                  strokeWidth=".5"
                  strokeLinejoin="round"
                />
                <path
                  d={`M${x + ex} ${y + ey}L${x + w + ex} ${y + dy + ey}`}
                  stroke="#ffe39c"
                  strokeWidth=".8"
                />
                <path
                  data-contact=""
                  opacity="0"
                  d={`${top} ${front}`}
                  fill="#fff7dc"
                />
              </g>
            );
          })}
        </g>
        <g data-switch="">
          <g transform="translate(320 370)">
            {[-146, 146].map((x) => (
              <use key={x} x={x} y={36} href={"#" + part("post")} />
            ))}
            <use y="20" href={"#" + part("post")} />
            <use transform="scale(.75)" href={"#" + part("plate")} />
            <path
              d="M-116-39v45L0 73 116 6v-45"
              fill="#135548"
              stroke="#a4e8cb"
            />
            <path d="M0 73l116-67v-45L0 26Z" fill="#0d342d" stroke="#81ae9c" />
            <path d="M-116-39v45L0 73 116 6v-45" fill={paint("hatch")} />
            <path
              d="M-116-39L0-106 116-39 0 28Z"
              fill="#438e78"
              stroke="#cefde2"
              strokeWidth="2"
            />
            <ellipse
              cy="-39"
              rx="70"
              ry="39"
              fill="#0c2925"
              stroke="#99edd0"
              strokeWidth="2"
            />
            <g clipPath={paint("socket")}>
              <g data-shaft="">
                <path
                  d="M-36-136v126l36 21 36-21v-126"
                  fill="#e0a45b"
                  stroke="#ffedb8"
                />
                <path d="M0 11v-126l36-21v126" fill="#aa6029" />
              </g>
            </g>
            {Array.from({ length: 7 }, (_, i) => (
              <g key={i} transform={`translate(0 ${-40 - i * 11})`}>
                <g data-coil="" style={{ "--pitch": i / 7.5 } as CSSProperties}>
                  <path
                    d="M-50 1C-50 37 50 28 50-9"
                    stroke="#0d312a"
                    strokeWidth="8"
                  />
                  <path
                    d="M-50 0C-50 36 50 27 50-10"
                    stroke="#89b0a3"
                    strokeWidth="5"
                  />
                  <path
                    d="M-50-1C-50 35 50 26 50-11"
                    stroke="#f5f7df"
                    strokeWidth="2"
                  />
                </g>
              </g>
            ))}
            <ellipse
              data-shadow=""
              cy="-39"
              rx="70"
              ry="39"
              fill="#06251c"
              opacity=".24"
            />
            {["M-116 -39L0 28", "M116 -39L0 28"].map((d) => (
              <g key={d} strokeLinecap="round" strokeLinejoin="round" fill="none">
                <path
                  data-housing-top-bloom=""
                  pathLength="1"
                  strokeDasharray="0.55 2"
                  strokeDashoffset="0.6"
                  opacity="0"
                  stroke="#5ef2c8"
                  strokeOpacity="0.34"
                  strokeWidth="3.2"
                  d={d}
                />
                <path
                  data-housing-top=""
                  pathLength="1"
                  strokeDasharray="0.55 2"
                  strokeDashoffset="0.6"
                  opacity="0"
                  stroke="#eafff5"
                  strokeWidth="1.6"
                  d={d}
                />
              </g>
            ))}
            {["M0 28V73", "M-116 -39V6L0 73", "M116 -39V6L0 73"].map((d) => (
              <g key={d} strokeLinecap="round" strokeLinejoin="round" fill="none">
                <path
                  data-housing-bloom=""
                  pathLength="1"
                  strokeDasharray="0.55 2"
                  strokeDashoffset="0.6"
                  opacity="0"
                  stroke="#5ef2c8"
                  strokeOpacity="0.34"
                  strokeWidth="3.2"
                  d={d}
                />
                <path
                  data-housing-flow=""
                  pathLength="1"
                  strokeDasharray="0.55 2"
                  strokeDashoffset="0.6"
                  opacity="0"
                  stroke="#eafff5"
                  strokeWidth="1.6"
                  d={d}
                />
              </g>
            ))}
            <ellipse
              data-contact=""
              cy="-39"
              rx="70"
              ry="39"
              stroke="#d4ffec"
              strokeWidth="2"
              opacity="0"
            />
          </g>
        </g>
        <g data-view="">
          <g data-cap="">
            <g transform="translate(320 130)">
              <path
                d="M-166 0L-190 69Q-194 88-181 97L-21 189Q0 202 21 189L181 97Q194 88 190 69L166 0Z"
                fill="#176951"
                stroke="#8dffcd"
              />
              <path
                d="M-165-3L-190 67Q-194 79-179 89L-22 179Q0 192 22 179L179 89Q194 79 190 67L165-3Z"
                fill="#4ed6a6"
                stroke="#a8fed4"
              />
              <path
                d="M15 86L164-4 190 67Q194 79 179 89L22 179Q12 185 3 185Z"
                fill="#209874"
              />
              <path
                d="M-165-3L-190 67Q-194 79-179 89L-22 179Q0 192 22 179L179 89Q194 79 190 67L165-3Z"
                fill={paint("grain")}
              />
              <path d="M-19 90L-22 179Q0 192 22 179L19 90" fill="#52d3a6" />
              <path
                d="M-18 93L-21 179M-165 2L-188 69"
                stroke="#d3ffe1"
                strokeWidth="2"
              />
              <use
                href={"#" + part("face")}
                fill="#94ffce"
                stroke="#dcffeb"
                strokeWidth="3"
              />
              <use
                href={"#" + part("face")}
                transform="scale(.957)"
                fill={paint("grain")}
                stroke="#59d3a3"
              />
              <path
                d="M0 36H17L26 48 50 0H66L34 64H21ZM69 8 96 32 60 64H42L46 56 73 32 62 22Z"
                transform="matrix(1.75 1.01 -1.75 1.01 -28 -81)"
                fill="#06392d"
              />
              <path
                data-cap-flash=""
                opacity="0"
                d="M0 36H17L26 48 50 0H66L34 64H21ZM69 8 96 32 60 64H42L46 56 73 32 62 22Z"
                transform="matrix(1.75 1.01 -1.75 1.01 -28 -81)"
                fill="#eafff5"
              />
              <path
                data-cap-edge=""
                pathLength="1"
                strokeDasharray="0.45 2"
                strokeDashoffset="0.5"
                opacity="0"
                d="M-18 93L-21 179"
                stroke="#eafff5"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                data-cap-edge=""
                pathLength="1"
                strokeDasharray="0.45 2"
                strokeDashoffset="0.5"
                opacity="0"
                d="M18 93L21 179"
                stroke="#eafff5"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                data-cap-edge=""
                pathLength="1"
                strokeDasharray="0.45 2"
                strokeDashoffset="0.5"
                opacity="0"
                d="M-165 2L-188 69"
                stroke="#eafff5"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                data-cap-edge=""
                pathLength="1"
                strokeDasharray="0.45 2"
                strokeDashoffset="0.5"
                opacity="0"
                d="M165 2L188 69"
                stroke="#eafff5"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <g
                transform="matrix(.866 .5 0 1 -139 83)"
                stroke="#18634c"
                strokeWidth="3"
              >
                <path d="M0 0h35M0 6h24" />
              </g>
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}