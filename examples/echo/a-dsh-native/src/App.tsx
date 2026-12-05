import { useCallback, useEffect, useRef, useState } from 'react';
import { createGame } from './game/engine';
import type { EchoGame, HudSnapshot } from './game/types';
import { Hud } from './ui/Hud';
import { IntroScreen } from './ui/IntroScreen';
import { ClearOverlay, FailedOverlay, GameClearOverlay } from './ui/Overlays';
import { TitleScreen } from './ui/TitleScreen';

const SCREEN_LABEL: Record<HudSnapshot['screen'], string> = {
  title: '标题：ECHO',
  intro: '关卡介绍',
  play: '游戏进行中',
  clear: '关卡通过',
  failed: '循环中断',
  gameclear: '全部通关',
};

/** Sum entries whose level index is below `upto`. */
function sumLevels(values: Map<number, number>, upto: number): number {
  let total = 0;
  values.forEach((value, index) => {
    if (index < upto) total += value;
  });
  return total;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameRef = useRef<EchoGame | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);

  // Per-level totals derived only from HUD snapshots (engine aggregates
  // double-count the level they were reported on, so the shell keeps its own).
  const loopsByLevel = useRef<Map<number, number>>(new Map());
  const deathsByLevel = useRef<Map<number, number>>(new Map());

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const game = createGame({ canvas });
    gameRef.current = game;
    const unsubscribe = game.subscribe(setHud);
    return () => {
      unsubscribe();
      game.destroy();
      gameRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!hud) return;
    if (hud.screen === 'title' || (hud.screen === 'intro' && hud.levelIndex === 0)) {
      loopsByLevel.current.clear();
      deathsByLevel.current.clear();
      return;
    }
    if (hud.screen === 'play' || hud.screen === 'failed' || hud.screen === 'clear') {
      deathsByLevel.current.set(hud.levelIndex, hud.deaths);
    }
    if (hud.screen === 'clear') {
      loopsByLevel.current.set(hud.levelIndex, hud.loopsUsed);
    }
  }, [hud]);

  const handleStart = useCallback(() => {
    gameRef.current?.start();
  }, []);
  const handleNext = useCallback(() => {
    gameRef.current?.next();
  }, []);
  const handleRestart = useCallback(() => {
    gameRef.current?.restart();
  }, []);
  const handleToggleMute = useCallback(() => {
    gameRef.current?.toggleMute();
  }, []);

  const cumulativeLoops = hud
    ? sumLevels(loopsByLevel.current, hud.levelIndex) + hud.loopsUsed
    : 0;
  const totalLoops = hud
    ? sumLevels(loopsByLevel.current, hud.levelCount) ||
      Math.max(0, hud.runLoops - hud.loopsUsed)
    : 0;
  const totalDesyncs = hud ? sumLevels(deathsByLevel.current, hud.levelCount) : 0;

  return (
    <div className="app">
      <canvas ref={canvasRef} className="game-canvas" role="img" aria-label="ECHO 游戏画面" />
      <div className="fx-vignette" aria-hidden="true" />
      <div className="fx-scanlines" aria-hidden="true" />
      <div className="frame-corners" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>

      <div className="ui-root">
        {hud && hud.screen === 'title' ? <TitleScreen onStart={handleStart} /> : null}
        {hud && hud.screen === 'intro' ? <IntroScreen key={`intro-${hud.levelIndex}`} hud={hud} /> : null}
        {hud && hud.screen === 'play' ? (
          <Hud key={`hud-${hud.levelIndex}`} hud={hud} onToggleMute={handleToggleMute} />
        ) : null}
        {hud && hud.screen === 'clear' ? (
          <ClearOverlay hud={hud} cumulativeLoops={cumulativeLoops} onNext={handleNext} />
        ) : null}
        {hud && hud.screen === 'failed' ? <FailedOverlay hud={hud} onRestart={handleRestart} /> : null}
        {hud && hud.screen === 'gameclear' ? (
          <GameClearOverlay
            hud={hud}
            totalLoops={totalLoops}
            totalDesyncs={totalDesyncs}
            onRestart={handleStart}
          />
        ) : null}
      </div>

      <p className="sr-only" aria-live="polite">
        {hud ? SCREEN_LABEL[hud.screen] : ''}
      </p>
    </div>
  );
}
