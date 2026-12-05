import type { HudSnapshot } from '../game/types';
import { pad2 } from './format';

interface IntroScreenProps {
  hud: HudSnapshot;
}

/**
 * Short level card shown between loops. Its lifetime (~1.1s) is owned by the
 * engine; the fade is a pure CSS animation matched to that duration.
 */
export function IntroScreen({ hud }: IntroScreenProps) {
  return (
    <div className="screen screen--intro">
      <div className="intro">
        <p className="intro__level">
          LEVEL {pad2(hud.levelIndex + 1)} — {pad2(hud.levelCount)}
        </p>
        <h2 className="intro__name">{hud.levelName}</h2>
        <p className="intro__tagline">{hud.levelTagline}</p>
        <div className="intro__rule" aria-hidden="true" />
        <p className="intro__hint">{hud.levelHint}</p>
      </div>
    </div>
  );
}
