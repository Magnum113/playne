import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer/decoder';

export const modelReader = () => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
