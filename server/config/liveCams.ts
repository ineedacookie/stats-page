// Camera sources include YouTube broadcasts, HLS streams, and live snapshots.
interface LiveCamBase {
  id: string
  title: string
  location: string
}

export type LiveCamDefinition =
  | (LiveCamBase & {
      kind: 'youtube-channel'
      // Channel handle (without '@'); its `/live` URL resolves the current
      // live video. `title` here is only a fallback if the live title is empty.
      handle: string
    })
  | (LiveCamBase & {
      kind: 'youtube-video'
      // A specific broadcast URL published by a trusted source page.
      // Keep these limited to feeds that are intended to run continuously.
      videoId: string
    })
  | (LiveCamBase & {
      kind: 'hls'
      hlsUrl: string
    })
  | (LiveCamBase & {
      kind: 'snapshot'
      imageUrl: string
    })
  | (LiveCamBase & {
      kind: 'fish-doorbell'
      pageUrl: string
    })
  | (LiveCamBase & {
      kind: 'verkada'
      // Verkada auth/embed URL published by the source site. We resolve this to
      // a short-lived HLS manifest token server-side and proxy playback.
      authUrl: string
    })

// San Diego Zoo publishes each cam as a direct HLS stream on its public CDN
// (open CORS). Channels drift occasionally (e.g. `zssd-panda` -> `zssd-panda2024`);
// find the current one on the cam's page under https://zoo.sandiegozoo.org/live-cameras.
const camzone = (channel: string): string =>
  `https://${channel}.hls.camzonecdn.com/CamzoneStreams/${channel}/playlist.m3u8`

// Curated for ad-free live playback. Idle/offline cams are skipped
// automatically.
//
// Ad policy: YouTube entries must be official nonprofit or government feeds
// that do not monetize their live broadcasts. Do not add commercial channels
// with uncertain ad behavior. YouTube ultimately controls its embeds, so this
// is a best-effort policy rather than an absolute technical guarantee.
//
// - explore.org: nonprofit live-nature-cam network. Non-monetized YouTube live
//   streams played through YouTube's adaptive player. (Includes Katmai National
//   Park's Brooks Falls bear cams.)
// - Friends of Big Bear Valley: nonprofit eagle cams, free and non-monetized.
// - National Park Service: official U.S. government educational feeds.
// - Monterey Bay Aquarium: nonprofit aquarium education feeds.
// - Duluth Harbor Cam (LSMMA partner): nonprofit maritime city-harbor cams.
// - Noyo Center for Marine Science: nonprofit harbor live cam.
// - Coral City Camera: nonprofit urban marine education cam (Miami).
// - NASA: official U.S. government live space views.
// - NOAA Ocean Exploration: official U.S. government ocean expeditions.
// - USGS: official U.S. government volcano livestreams.
// - Cornell Lab Bird Cams: nonprofit ornithology education livestreams.
// - The Whale Museum: nonprofit marine-research webcam feed.
// - UAF Fairbanks Aurora Cam: educational aurora feed (via explore.org).
// - Raptor Resource Project: nonprofit eagle and raptor nest cams.
// - U.S. Fish & Wildlife Service: a federal live wildlife cam.
// - San Diego Zoo: direct HLS from the zoo's own CDN.
// - Coeur d'Alene Floating Green: Verkada-hosted live cam resolved/proxied
//   server-side because embed-domain restrictions block direct embedding here.
export const LIVE_CAMS: LiveCamDefinition[] = [
  // Requested source pages (verified embeds):
  // - https://www.hyrumdamcam.com/
  // - https://friendsofbigbearvalley.org/livestream/
  { id: 'explore-bears', kind: 'youtube-channel', handle: 'explorebears', title: 'Brooks Falls Bears', location: 'explore.org' },
  { id: 'brooks-falls-low', kind: 'youtube-video', videoId: 'EwTH5yY7Mks', title: 'Brooks Falls Bears Low', location: 'Brooks Falls, Katmai National Park' },
  { id: 'brooks-falls-high', kind: 'youtube-video', videoId: 'J7ZrIDvqlic', title: 'Brooks Falls Bears Upper', location: 'Brooks Falls, Katmai National Park' },
  { id: 'hyrum-dam-live', kind: 'youtube-video', videoId: 'xE5HObctj6c', title: 'Hyrum Dam Live Cam', location: 'Hyrum, Utah' },
  { id: 'fobbv-eagle-cam-1', kind: 'youtube-video', videoId: 'B4-L2nfGcuE', title: 'Big Bear Bald Eagle Nest - Cam 1', location: 'Big Bear Valley, California' },
  { id: 'fobbv-eagle-cam-2', kind: 'youtube-video', videoId: '41eq4VzCYc4', title: 'Big Bear Bald Eagle Wide View - Cam 2', location: 'Big Bear Valley, California' },
  { id: 'nps-live', kind: 'youtube-channel', handle: 'nationalparkservice', title: 'National Park Service Live', location: 'U.S. National Park Service' },
  { id: 'monterey-bay-aquarium-live', kind: 'youtube-channel', handle: 'MontereyBayAquarium', title: 'Monterey Bay Aquarium Live Cam', location: 'Monterey Bay Aquarium, California' },
  { id: 'duluth-canal-cam', kind: 'youtube-video', videoId: 'HPS48TMmNag', title: 'Duluth Canal Cam', location: 'Duluth Harbor, Minnesota' },
  { id: 'noyo-harbor-cam', kind: 'youtube-video', videoId: 'Yk1KoIAj6A8', title: 'Noyo Harbor Cam', location: 'Fort Bragg, California' },
  { id: 'coral-city-camera', kind: 'youtube-video', videoId: '7i8ARjIeM2k', title: 'Coral City Camera', location: 'Miami, Florida' },
  { id: 'nasa-iss-earth-view', kind: 'youtube-video', videoId: 'awQzjn72bI0', title: 'ISS Earth View', location: 'NASA / Low Earth Orbit' },
  { id: 'noaa-ocean-exploration-live', kind: 'youtube-channel', handle: 'oceanexplorergov', title: 'NOAA Ocean Exploration Live', location: 'NOAA Ocean Exploration' },
  { id: 'usgs-kilauea-v1', kind: 'youtube-video', videoId: 'HggWKlZv9yk', title: 'Kilauea Volcano Live (V1)', location: 'Hawaiian Volcano Observatory, Hawaii' },
  { id: 'usgs-kilauea-v2', kind: 'youtube-video', videoId: 'Tz5tPqRRv1Y', title: 'Kilauea Volcano Live (V2)', location: 'Hawaiian Volcano Observatory, Hawaii' },
  { id: 'usgs-kilauea-v3', kind: 'youtube-video', videoId: 'gXKuUyKt8mc', title: 'Kilauea Volcano Live (V3)', location: 'Hawaiian Volcano Observatory, Hawaii' },
  { id: 'cornell-bird-cams', kind: 'youtube-channel', handle: 'CornellBirdCams', title: 'Cornell Bird Cams', location: 'Cornell Lab of Ornithology' },
  // https://www.doc.govt.nz/royalcam
  { id: 'nz-royal-albatross', kind: 'youtube-video', videoId: 'Mm_zVDDUeNA', title: 'Royal Albatross Cam', location: 'Pukekura / Taiaroa Head, New Zealand' },
  { id: 'whale-museum-live', kind: 'youtube-channel', handle: 'thewhalemuseum', title: 'Lime Kiln Lighthouse Webcam', location: 'San Juan Island, Washington' },
  { id: 'uaf-fairbanks-aurora', kind: 'youtube-video', videoId: 'O52zDyxg5QI', title: 'Fairbanks Aurora Camera', location: 'Fairbanks, Alaska' },
  { id: 'raptor-resource-live', kind: 'youtube-channel', handle: 'RaptorResourceProject', title: 'Raptor Resource Project Live', location: 'Decorah, Iowa' },

  // explore.org category channels add whichever other broadcast is currently
  // featured live, while the entries above guarantee the requested viewpoints.
  { id: 'explore-nature', kind: 'youtube-channel', handle: 'ExploreLiveNatureCams', title: 'Featured Nature Cam', location: 'explore.org' },
  { id: 'explore-oceans', kind: 'youtube-channel', handle: 'ExploreOceans', title: 'Ocean Cam', location: 'explore.org' },
  { id: 'explore-birds', kind: 'youtube-channel', handle: 'ExploreBirds', title: 'Bird & Eagle Cams', location: 'explore.org' },
  { id: 'explore-pandas-polar', kind: 'youtube-channel', handle: 'ExplorePandasandPolarBears', title: 'Pandas & Polar Bears', location: 'explore.org' },
  { id: 'explore-sloth-macaws', kind: 'youtube-channel', handle: 'ExploreSlothandMacaws', title: 'Sloths & Macaws', location: 'explore.org' },
  { id: 'explore-penguins-puffins', kind: 'youtube-channel', handle: 'ExplorePenguinsandPuffins', title: 'Penguins & Puffins', location: 'explore.org' },
  { id: 'explore-owls-condors', kind: 'youtube-channel', handle: 'ExploreOwlsandCondors', title: 'Owls & Condors', location: 'explore.org' },
  { id: 'explore-osprey-falcons', kind: 'youtube-channel', handle: 'ExploreOspreyandFalcons', title: 'Osprey & Falcons', location: 'explore.org' },
  { id: 'explore-whales-seals', kind: 'youtube-channel', handle: 'ExploreWhalesWalrusesSeals', title: 'Whales, Walruses & Seals', location: 'explore.org' },
  { id: 'explore-zen', kind: 'youtube-channel', handle: 'ExploreZenDen', title: 'Zen Den', location: 'explore.org' },
  { id: 'explore-africa', kind: 'youtube-channel', handle: 'ExploreAfrica', title: 'African Wildlife', location: 'explore.org' },
  { id: 'explore-farm', kind: 'youtube-channel', handle: 'ExploreFarmLife', title: 'Farm Life', location: 'explore.org' },
  { id: 'explore-wolves-bison', kind: 'youtube-channel', handle: 'ExploreWolvesandBison', title: 'Wolves & Bison', location: 'explore.org' },
  { id: 'explore-apes', kind: 'youtube-channel', handle: 'ExploreGreatApes', title: 'Great Apes', location: 'explore.org' },
  { id: 'explore-hummingbirds', kind: 'youtube-channel', handle: 'ExploreHummingbirds', title: 'Hummingbirds', location: 'explore.org' },
  // U.S. Fish & Wildlife Service (YouTube, federal / ad-free)
  { id: 'usfws-eagles', kind: 'youtube-channel', handle: 'USFWS', title: 'Bald Eagle Nest Cam', location: 'U.S. Fish & Wildlife Service' },

  // Coeur d'Alene Resort Golf Course (Verkada embed)
  {
    id: 'floating-green-course',
    kind: 'verkada',
    title: 'Floating Green 14th Hole',
    location: 'Coeur d’Alene Resort Golf Course',
    authUrl:
      'https://vauth.command.verkada.com/__v/the-hagadone-corporation/embed/html/8221eb92-97ac-4ab8-900e-7f0e21c83474/?widescreen=1',
  },

  // Corn Palace (Mitchell, South Dakota)
  { id: 'corn-palace', kind: 'hls', title: 'Corn Palace', location: 'Mitchell, South Dakota', hlsUrl: 'https://cornpalace.com/157/Corn-Cam' },

  // https://www.rhb.ch/en/news/livestream/
  { id: 'rhaetian-railway', kind: 'hls', title: 'Rhaetian Railway', location: 'Graubünden, Switzerland', hlsUrl: 'https://h058.video-stream-hosting.de/vocom-live/_definst_/smil:livestream.smil/playlist.m3u8' },

  // https://en.jigokudani-yaenkoen.co.jp/livecam2/still_en.php
  { id: 'jigokudani-snow-monkeys', kind: 'snapshot', title: 'Snow Monkeys at Jigokudani', location: 'Nagano, Japan', imageUrl: 'https://en.jigokudani-yaenkoen.co.jp/livecam2/camera.php?action=image&v=jpg:1920x1080' },
  // https://www.nazarequalifica.pt/index.php/en/praia-norte/webcams
  { id: 'nazare-big-waves', kind: 'hls', title: 'Nazaré Big Waves', location: 'Praia do Norte, Portugal', hlsUrl: 'https://video-auth1.iol.pt/beachcam/canhaonazare/playlist.m3u8' },
  { id: 'buchloe-honey-bee-hive', kind: 'youtube-video', title: 'Inside the Honey Bee Hive', location: 'Buchloe, Germany', videoId: 'dBzbfKXQDjI' },
  { id: 'yellowstone-old-faithful', kind: 'snapshot', title: 'Old Faithful & Upper Geyser Basin', location: 'Yellowstone National Park, Wyoming', imageUrl: 'https://cdn.pixelcaster.com/public.pixelcaster.com/snapshots/yellowstone-old-faithful/latest_1920x.jpg' },
  // https://www.eso.org/public/outreach/webcams/
  { id: 'eso-paranal-observatory', kind: 'snapshot', title: 'Paranal Observatory', location: 'Atacama Desert, Chile', imageUrl: 'https://www.eso.org/public/archives/static/pano/latest/pano_PV_960x.jpg' },
  { id: 'utrecht-fish-doorbell', kind: 'fish-doorbell', title: 'Fish Doorbell', location: 'Utrecht, Netherlands', pageUrl: 'https://visdeurbel.nl/en/' },

  // https://www.snowbasin.com/the-mountain/web-cams/
  { id: 'snowbasin-needles', kind: 'hls', title: 'Needles', location: 'Snowbasin, Utah', hlsUrl: 'https://b15.hdrelay.com/camera/1b6ed87c-f919-4e59-b9cc-7480e3ca31c3/relay/playlist.m3u8' },
  { id: 'snowbasin-base-area', kind: 'hls', title: 'Base Area', location: 'Snowbasin, Utah', hlsUrl: 'https://b15.hdrelay.com/camera/621944828db58d080b9eac8b/relay/playlist.m3u8' },
  { id: 'snowbasin-demoisy', kind: 'hls', title: 'Top of DeMoisy', location: 'Snowbasin, Utah', hlsUrl: 'https://b15.hdrelay.com/camera/64cd66793523045919f02c58/relay/playlist.m3u8' },
  { id: 'snowbasin-snowstake', kind: 'hls', title: 'Snowstake', location: 'Snowbasin, Utah', hlsUrl: 'https://b15.hdrelay.com/camera/09f922af-169d-4949-9bb7-295c6a859daa/relay/playlist.m3u8' },

  // San Diego Zoo (direct HLS)
  { id: 'sdz-elephants', kind: 'hls', title: 'Elephant Valley', location: 'San Diego Zoo Safari Park', hlsUrl: camzone('zssd-elephant-2025') },
  { id: 'sdz-platypus', kind: 'hls', title: 'Platypus', location: 'San Diego Zoo Safari Park', hlsUrl: camzone('zssd-platypus2') },
  { id: 'sdz-giraffes', kind: 'hls', title: 'Giraffes', location: 'San Diego Zoo Safari Park', hlsUrl: camzone('zssd-kijami') },
  { id: 'sdz-burrowing-owls', kind: 'hls', title: 'Burrowing Owls', location: 'San Diego Zoo Safari Park', hlsUrl: camzone('zssd-owlburrow') },
  { id: 'sdz-panda', kind: 'hls', title: 'Giant Pandas', location: 'San Diego Zoo', hlsUrl: camzone('zssd-panda2024') },
  { id: 'sdz-polar', kind: 'hls', title: 'Polar Bears', location: 'San Diego Zoo', hlsUrl: camzone('polarplunge') },
  { id: 'sdz-ape', kind: 'hls', title: 'Great Apes', location: 'San Diego Zoo', hlsUrl: camzone('ape') },
  { id: 'sdz-penguin', kind: 'hls', title: 'African Penguins', location: 'San Diego Zoo', hlsUrl: camzone('zssd-penguin') },
  { id: 'sdz-koala', kind: 'hls', title: 'Koalas', location: 'San Diego Zoo', hlsUrl: camzone('zssd-koala') },
  { id: 'sdz-hippo', kind: 'hls', title: 'Hippos', location: 'San Diego Zoo', hlsUrl: camzone('zssd-hippo') },
  { id: 'sdz-red-panda', kind: 'hls', title: 'Red Pandas', location: 'San Diego Zoo', hlsUrl: camzone('zssd-rpanda') },
]
