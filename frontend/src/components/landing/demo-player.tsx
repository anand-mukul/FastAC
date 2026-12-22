"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Maximize2, Minimize2, Pause, Play, RotateCcw, RotateCw } from "lucide-react";
import styles from "./demo.module.css";

const clips = {
  multifile: {
    title: "Multi-file editing", duration: 34.542,
    chapters: [
      {at:0, title:"Explore files", description:"Check the task and the React project in Cloud Labs."},
      {at:8, title:"Review edits", description:"Follow each of the five file changes in the side panel."},
      {at:23, title:"Run preview", description:"Run the updated project and check the Vite preview."},
    ],
  },
  clipboard: {
    title:"Smart Clipboard", duration:18.75,
    chapters: [
      {at:0, title:"Copy code", description:"Copy the snippet and check the preview in Smart Clipboard."},
      {at:4, title:"Replace", description:"Review the editor contents before confirming the replacement."},
      {at:8, title:"Check result", description:"Watch the lab load the updated page alongside the code."},
    ],
  },
};

function clock(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}

export function DemoPlayer({ clip, playRequest }: { clip: keyof typeof clips; playRequest: number }) {
  const player = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const info = clips[clip];
  const src = "/media/fastac-" + clip + "-demo.mp4";
  const [duration, setDuration] = useState(info.duration);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [full, setFull] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [hover, setHover] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [message, setMessage] = useState("");

  const current = info.chapters.filter(chapter=>chapter.at <= time).length - 1;
  const chapter = info.chapters[Math.max(current,0)];

  useEffect(() => {
    const change = () => setFull(!!document.fullscreenElement && document.fullscreenElement === player.current);
    const pause = () => { if (document.hidden) video.current?.pause(); };
    // A hero click starts playback while the browser is scrolling to the player.
    let wasVisible = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (wasVisible && !entry.isIntersecting && !document.fullscreenElement) video.current?.pause();
      wasVisible = entry.isIntersecting;
    });
    if (player.current) observer.observe(player.current);
    document.addEventListener("fullscreenchange", change);
    document.addEventListener("visibilitychange", pause);
    return () => {
      observer.disconnect();
      document.removeEventListener("fullscreenchange", change);
      document.removeEventListener("visibilitychange", pause);
    };
  }, []);

  // The hero requests playback. Direct links and tab changes leave the video paused.
  useEffect(() => {
    const media = video.current;
    if (!media || !playRequest || !media.paused) return;
    void media.play().catch((error: Error) => {
      if (error.name !== "AbortError" && error.name !== "NotAllowedError") setFailed(true);
    });
  }, [playRequest]);

  async function toggle() {
    const media = video.current;
    if (!media) return;
    setMessage("");
    if (!media.paused) return media.pause();
    if (!full && player.current && player.current.getBoundingClientRect().bottom > window.innerHeight) {
      player.current.scrollIntoView({block:"nearest"});
    }
    try { await media.play(); }
    catch (error) {
      if ((error as Error).name !== "AbortError") setFailed(true);
    }
  }
  function seek(seconds: number) {
    if (!video.current) return;
    const instant = Math.max(0, Math.min(seconds, duration));
    if (video.current.ended) setPlaying(false);
    video.current.currentTime = instant;
    setTime(instant);
  }
  async function fullscreen() {
    try {
      if (full) await document.exitFullscreen();
      else if (player.current?.requestFullscreen) await player.current.requestFullscreen();
      else {
        const media = video.current as HTMLVideoElement & {webkitEnterFullscreen?: () => void};
        if (!media?.webkitEnterFullscreen) throw new Error();
        media.webkitEnterFullscreen();
      }
    } catch { setMessage("Full screen isn’t available in this browser."); }
  }

  const label = playing ? "Pause demo" : time >= duration ? "Replay demo" : "Play demo";
  return <figure ref={player} className={styles.player} aria-label={info.title}
    onKeyDown={event => {
      if ((event.target as HTMLElement).matches("input,select")) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key.toLowerCase() === "k") { event.preventDefault(); void toggle(); }
      if (event.key.toLowerCase() === "f") { event.preventDefault(); void fullscreen(); }
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        seek(time + (event.key === "ArrowRight" ? 5 : -5));
      }
    }}>
    <div className={styles.screen}>
      <video ref={video} muted playsInline preload="metadata" aria-label={info.title}
        poster={"/media/" + clip + "-demo-poster.webp"}
        onLoadedMetadata={event => {
          if (Number.isFinite(event.currentTarget.duration)) setDuration(event.currentTarget.duration);
          event.currentTarget.playbackRate = speed;
        }}
        onPlay={() => setPlaying(true)}
        onPlaying={()=>setWaiting(false)}
        onWaiting={()=>setWaiting(true)}
        onCanPlay={()=>setWaiting(false)}
        onPause={() => {setPlaying(false);setWaiting(false);}}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={event => setTime(event.currentTarget.currentTime)}
        onError={() => setFailed(true)}>
        <source src={src} type="video/mp4" onError={() => setFailed(true)} />
      </video>
      {!failed && <button type="button" className={styles.overlay} onClick={toggle} aria-label={label}>
        {waiting && playing && <span role="status"><LoaderCircle className="motion-safe:animate-spin"/>Loading</span>}
        {!playing && (time === 0 || time >= duration) && <span>
          {time >= duration ? <RotateCcw/> : <Play fill="currentColor"/>}
          {time >= duration ? "Replay" : "Play demo"} <small>{clock(duration)}</small>
        </span>}
      </button>}
    </div>
    {failed ? <p role="alert" className="p-5 text-sm">Playback unavailable. <a href={src} className="underline">Open the video</a> or choose Screenshots.</p> :
    <div className={styles.controls}>
      <div className={styles.timeline} onPointerLeave={()=>setHover(null)}
        onPointerMove={e=>{
          if (e.pointerType !== "mouse") return;
          const box = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0,Math.min(1,(e.clientX-box.left)/box.width));
          setHover(ratio);
          if (preview.current) preview.current.currentTime = ratio * duration;
        }}>
        <input aria-label="Seek demo" aria-valuetext={clock(time)} type="range" min={0} max={duration} step={0.1}
          value={time} onChange={e=>seek(e.currentTarget.valueAsNumber)}
          style={{backgroundImage: "linear-gradient(to right,#9fffd1 "+100*time/duration+"%,#46605b 0)"}}/>
        {info.chapters.slice(1).map(part=><i key={part.at} style={{left:100*part.at/duration+"%"}}/>)}
        {hover !== null && <div className={styles.preview} style={{left:"clamp(76px,"+hover*100+"%,100% - 76px)"}}>
          <video aria-hidden="true" ref={preview} src={src} playsInline muted
            onLoadedMetadata={e=>{e.currentTarget.currentTime=hover*duration;}}/>
          <span>{clock(hover*duration)} · {info.chapters.filter(c=>c.at<=hover*duration).at(-1)?.title}</span>
        </div>}
      </div>
      <div className={styles.transport}>
        <button type="button" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>{playing ? <Pause fill="currentColor"/> : <Play fill="currentColor"/>}</button>
        <button type="button" onClick={()=>seek(time-5)} aria-label="Back 5 seconds" title="Back 5 seconds"><RotateCcw/></button>
        <button type="button" onClick={()=>seek(time+5)} aria-label="Forward 5 seconds" title="Forward 5 seconds"><RotateCw/></button>
        <span>{clock(time)} <span className="opacity-65">/ {clock(duration)}</span></span>
        <small className={styles.now}>{chapter.title}</small>
        <select aria-label="Playback speed" value={speed} onChange={e=>{
          const rate = Number(e.target.value);
          setSpeed(rate);
          if (video.current) video.current.playbackRate = rate;
        }}>
          {[0.5,0.75,1,1.25,1.5,2].map(rate=><option value={rate} key={rate}>{rate}×</option>)}
        </select>
        <button type="button" aria-label={full ? "Exit full screen" : "Full screen"} onClick={fullscreen}>{full ? <Minimize2/> : <Maximize2/>}</button>
      </div>
    </div>}
    {message && <p className="px-4 pb-3 text-sm" role="status">{message}</p>}
    {!failed && <div className={styles.chapters} role="group" aria-label="Demo chapters">
      {info.chapters.map((part,index)=><button key={part.at} type="button"
        aria-pressed={index===current} onClick={()=>{seek(part.at);if(!playing) void toggle();}}>
        <span>{clock(part.at)}</span>{part.title}
      </button>)}
    </div>}
    <figcaption><span>{failed ? info.title : chapter.description}</span><span>Silent recording</span></figcaption>
  </figure>;
}
