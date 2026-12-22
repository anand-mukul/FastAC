import { useId } from "react";
import styles from "./studio.module.css";

// Draw traces in board coordinates, then project them onto the switch's base.
const leads = [
  "M100 -108H198L278 -188H435L505 -258H764",
  "M100 -96H204L284 -176H338",
  "M100 -84H210L254 -128H391L455 -64H708",
  "M100 -72H216L260 -116H292",
  "M100 -60H222L266 -104H357L437 -24H728",
  "M100 -48H175",
  "M100 -36H230L260 -66H354",
  "M100 -24H238L268 -54H336L414 24H720",
  "M100 -12H246L276 -42H316",
  "M100 12H302L392 102H674",
  "M100 24H295L354 83",
  "M100 36H244L307 99H338",
  "M100 60H226L302 136H464L534 206H694",
  "M100 72H220L296 148H355",
  "M100 84H214L290 160H454L539 245H760",
  "M100 96H178",
];
const pads = [[338,-176],[292,-116],[175,-48],[354,-66],[316,-42],[354,83],[338,99],[355,148],[178,96]];

const rotations = [0, 90, 180, 270];

export function BoardTraces() {
  const id = useId().replaceAll(":", "");
  const side = id + "-leads";
  const board = id + "-board";

  return (
    <svg className={styles.traces} viewBox="-320 -285 1280 1140" fill="none" aria-hidden="true">
      <defs>
        {/* Each subpath starts under the plate. SVG restarts the dash at each move. */}
        <path id={side} d={leads.join("")} />
        <g id={board}>
          {rotations.map(angle => (
            <use key={angle} href={"#" + side} transform={"rotate(" + angle + ")"} />
          ))}
        </g>
      </defs>
      <g transform="matrix(.866 .5 -.866 .5 320 405)">
        <g opacity=".52">
          <use href={"#" + board} stroke="currentColor" strokeWidth="1.25" />
          {rotations.map(angle => (
            <g key={angle} transform={"rotate(" + angle + ")"}>
              <path d={leads[angle === 90 || angle === 180 ? 7 : 4]} stroke="#a0f7cb" strokeWidth="2" />
              {pads.map(([x, y], i) => (
                <circle key={x + "-" + y} cx={x} cy={y} r="4.5" strokeWidth="2"
                  stroke={i % 4 === 0 ? "#f2c785" : "currentColor"} />
              ))}
            </g>
          ))}
        </g>
        <g data-board-flow="" opacity="0" strokeLinecap="round" strokeLinejoin="round">
          <use href={"#" + board} stroke="#54ffbc" strokeWidth="8" strokeOpacity=".16" strokeDasharray="84 1024" />
          <use href={"#" + board} stroke="#65f9bd" strokeWidth="2.4" strokeOpacity=".82" strokeDasharray="62 1024" />
          <use href={"#" + board} stroke="#e3fff2" strokeWidth="2.8" strokeDasharray="18 1024" />
        </g>
      </g>
    </svg>
  );
}
