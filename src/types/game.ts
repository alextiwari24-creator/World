export type GameMode = 'offline' | 'online';
export type WorldViewMode = 'streetview' | '3d';
export type PlayerAction = 'idle' | 'walk' | 'run' | 'jump' | 'dash' | 'drive';
export type VehicleKind =
  | 'duke'
  | 'bullet'
  | 'hayabusa'
  | 'auto'
  | 'thar'
  | 'f1'
  | 'moto'
  | 'car'
  | 'buggy';
export type HairStyle = 'crop' | 'fade' | 'spiky' | 'bun';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface LivePose {
  lat: number;
  lng: number;
  heading: number;
  altitude: number;
  vx: number;
  vz: number;
  vy: number;
  speed: number;
  signedSpeed?: number;
  isBraking?: boolean;
  turnRate: number;
  steerInput: number;
  wheelieAngle: number;
  nitroActive: boolean;
  impactIntensity: number;
  cameraShake: number;
  action: PlayerAction;
  vehicleType: VehicleKind | null;
  camHeading: number;
  camPitch: number;
  camZoom: number;
  isMoving: boolean;
}

export interface PlayerState {
  id: string;
  name: string;
  color: string;
  lat: number;
  lng: number;
  heading: number;
  altitude: number;
  action: PlayerAction;
  vehicleType?: VehicleKind | null;
  score: number;
  hp: number;
  tags: number;
  isBot?: boolean;
}

export interface VehicleItem {
  id: string;
  kind: VehicleKind;
  lat: number;
  lng: number;
  heading: number;
  color: string;
  label: string;
}

export interface StuntRamp {
  id: string;
  lat: number;
  lng: number;
  heading: number;
  width: number;
  length: number;
  height: number;
}

export interface BeaconItem {
  id: string;
  lat: number;
  lng: number;
  kind: 'supply' | 'boost' | 'crown';
  points: number;
  label: string;
}

export interface DropCenter {
  lat: number;
  lng: number;
  label: string;
}

export interface ActivityToast {
  id: string;
  text: string;
  tone: 'info' | 'score' | 'alert';
}

export interface OperatorSkin {
  id: string;
  name: string;
  color: string;
  accent: string;
  skinTone: string;
  hairColor: string;
  hairStyle: HairStyle;
  pantsColor: string;
}

export const OPERATOR_SKINS: OperatorSkin[] = [
  {
    id: 'rohan',
    name: 'Rohan · Saffron Jacket',
    color: '#ea580c',
    accent: '#fbbf24',
    skinTone: '#c68863',
    hairColor: '#141210',
    hairStyle: 'spiky',
    pantsColor: '#18181b',
  },
  {
    id: 'aarav',
    name: 'Aarav · Cobalt Rider',
    color: '#2563eb',
    accent: '#38bdf8',
    skinTone: '#d9a077',
    hairColor: '#1f1916',
    hairStyle: 'fade',
    pantsColor: '#1e293b',
  },
  {
    id: 'priya',
    name: 'Priya · Crimson Stunt',
    color: '#dc2626',
    accent: '#fb7185',
    skinTone: '#c68863',
    hairColor: '#1c1512',
    hairStyle: 'bun',
    pantsColor: '#18181b',
  },
  {
    id: 'vikram',
    name: 'Vikram · Jade Street',
    color: '#059669',
    accent: '#34d399',
    skinTone: '#8d583c',
    hairColor: '#141210',
    hairStyle: 'crop',
    pantsColor: '#27272a',
  },
];

export interface CheatEntry {
  code: string;
  label: string;
  category: 'bike' | 'car' | 'stunt';
  vehicleKind?: VehicleKind;
  vehicleColor?: string;
  buff?: 'superjump' | 'skyfall' | 'nitro' | 'ramps';
}

export const INDIAN_BIKE_CHEATS: CheatEntry[] = [
  { code: '4215', label: 'Duke 390 Stunt', category: 'bike', vehicleKind: 'duke', vehicleColor: '#f97316' },
  { code: '9999', label: 'Bullet 350 Classic', category: 'bike', vehicleKind: 'bullet', vehicleColor: '#18181b' },
  { code: '7000', label: 'Hayabusa 1300R', category: 'bike', vehicleKind: 'hayabusa', vehicleColor: '#2563eb' },
  { code: '2020', label: 'Desi Auto-Rickshaw', category: 'car', vehicleKind: 'auto', vehicleColor: '#eab308' },
  { code: '9090', label: 'Thar 4x4 Black', category: 'car', vehicleKind: 'thar', vehicleColor: '#111827' },
  { code: '8000', label: 'Formula 1 Racer', category: 'car', vehicleKind: 'f1', vehicleColor: '#e11d48' },
  { code: '3000', label: 'Super Coupe', category: 'car', vehicleKind: 'car', vehicleColor: '#dc2626' },
  { code: '4444', label: 'Dune Buggy', category: 'car', vehicleKind: 'buggy', vehicleColor: '#f59e0b' },
  { code: '7777', label: 'Spawn Mega Ramps', category: 'stunt', buff: 'ramps' },
  { code: '1215', label: 'Super Jump Toggle', category: 'stunt', buff: 'superjump' },
  { code: '1120', label: 'Skyfall Stunt Drop', category: 'stunt', buff: 'skyfall' },
  { code: '9129', label: 'Max HP & Nitro', category: 'stunt', buff: 'nitro' },
];

export const INDIAN_CITY_PRESETS: Array<DropCenter & { subtitle: string }> = [
  { lat: 18.9432, lng: 72.8235, label: 'Mumbai Marine Drive', subtitle: 'Coastal Boulevard' },
  { lat: 28.6129, lng: 77.2295, label: 'New Delhi India Gate', subtitle: 'Kartavya Path' },
  { lat: 26.9239, lng: 75.8267, label: 'Jaipur Pink City', subtitle: 'Hawa Mahal Road' },
  { lat: 12.9756, lng: 77.6066, label: 'Bengaluru MG Road', subtitle: 'City Center' },
  { lat: 15.5553, lng: 73.7517, label: 'Goa Baga Coast', subtitle: 'Beach Strip' },
  { lat: 40.758, lng: -73.9855, label: 'New York Times Sq', subtitle: 'Global Bonus' },
];

export type AiWorldBiome =
  | 'urban'
  | 'suburban'
  | 'desert'
  | 'forest'
  | 'mountain'
  | 'coastal'
  | 'arctic'
  | 'historic'
  | 'rural';

export type AiRoadStyle =
  | 'asphalt'
  | 'cobble'
  | 'dirt'
  | 'sand'
  | 'boardwalk'
  | 'snow'
  | 'none';

export type AiLandmarkKind =
  | 'tower'
  | 'arch'
  | 'dome'
  | 'bridge'
  | 'rock'
  | 'dock'
  | 'temple'
  | 'billboard';

export interface AiWorldLandmark {
  name: string;
  kind: AiLandmarkKind;
  colorHex: string;
  heightMeters: number;
  offsetEast: number;
  offsetNorth: number;
}

export interface MapRoadSegment {
  id: string;
  name: string;
  highway: string;
  surface: string;
  widthMeters: number;
  points: Array<[number, number]>;
}

export interface MapBuildingFootprint {
  id: string;
  name: string;
  kind: string;
  heightMeters: number;
  polygon: Array<[number, number]>;
}

export interface MapWaterFeature {
  id: string;
  name: string;
  isArea: boolean;
  widthMeters: number;
  points: Array<[number, number]>;
}

export interface MapParkArea {
  id: string;
  name: string;
  kind: string;
  polygon: Array<[number, number]>;
}

export interface MapPoiNode {
  name: string;
  category: string;
  offsetEast: number;
  offsetNorth: number;
}

export interface MapsGroundingPlace {
  title: string;
  uri: string;
}

export interface AiWorldBlueprint {
  originLat: number;
  originLng: number;
  locationSummary: string;
  streetAddress: string;
  primaryRoadName: string;
  suggestedHeading: number;
  biome: AiWorldBiome;
  skyTopHex: string;
  skyHorizonHex: string;
  fogHex: string;
  sunColorHex: string;
  ambientColorHex: string;
  groundPrimaryHex: string;
  groundSecondaryHex: string;
  roadStyle: AiRoadStyle;
  roadWidth: number;
  buildingDensity: number;
  treeDensity: number;
  waterPresence: boolean;
  buildingPalette: string[];
  roofPalette: string[];
  foliagePalette: string[];
  landmarks: AiWorldLandmark[];
  atmosphericNotes: string;
  mapsPlaces: MapsGroundingPlace[];
  mapRoads: MapRoadSegment[];
  mapBuildings: MapBuildingFootprint[];
  mapWaters: MapWaterFeature[];
  mapParks: MapParkArea[];
  mapPois: MapPoiNode[];
}

