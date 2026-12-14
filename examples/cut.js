import { sequence } from 'framejet/scene';
import ripple from './ripple.js';
import orbit from './orbit.js';

export default sequence(
  [
    { ...ripple, duration: 4 },
    { ...orbit, duration: 8 },
  ],
  { fade: 1, fps: 30 },
);
