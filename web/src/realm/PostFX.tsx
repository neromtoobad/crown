// The realm's grade: AO, bloom, ACES, colour and SMAA. Loaded on its own, and not at Low quality.
// Edges are smoothed twice: MSAA on the scene itself (real extra samples on every edge), then SMAA on the graded
// picture for the bright edges MSAA can't settle.
import { Bloom, BrightnessContrast, EffectComposer, HueSaturation, N8AO, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { usePlay } from './play.ts';
import { useThree } from '@react-three/fiber';
import { Q, samplesAt } from './quality.ts';

/** One grade over everything, so generated buildings, hand-made props and rigged people read as one world.
 * Contact shadows (AO) where walls meet the ground, a whisper of bloom on the sun and gold, ACES, a little
 * contrast, a touch less saturation, a soft vignette, then SMAA. Each is subtle enough to need a toggle to notice. */
export default function PostFX() {
  const mode = usePlay().mode;
  const dpr = useThree((s) => s.viewport.dpr);
  if (new URLSearchParams(location.search).has('nofx')) return null;
  return (
    <EffectComposer multisampling={samplesAt(dpr)} enableNormalPass={false}>
      {mode === 'play' ? <N8AO aoRadius={3.2} distanceFalloff={1.2} intensity={2.4} quality={Q.aoFull ? 'high' : 'medium'} halfRes={!Q.aoFull} color="#1c2230" /> : <></>}
      <Bloom luminanceThreshold={0.92} luminanceSmoothing={0.15} intensity={0.32} mipmapBlur />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <HueSaturation saturation={-0.06} />
      <BrightnessContrast contrast={0.07} brightness={0.01} />
      <Vignette offset={0.32} darkness={0.42} />
      <SMAA />
    </EffectComposer>
  );
}
