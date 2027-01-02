# Third-party licences and attributions

This repository contains the project's own source code only. Models, videos and map tiles are used under their
own licences and are **not redistributed** here. No project licence has been chosen yet (see the note at the end).

## Demo traffic footage (Pexels, Pixabay)

The camera monitoring page plays 6 street-level and pole-level clips of South Asian junctions (Pakistan, Bangladesh,
India), chosen to resemble fixed CCTV views - no drone or timelapse footage. They are used under the
[Pexels License](https://www.pexels.com/license/) and the [Pixabay Content License](https://pixabay.com/service/license-summary/)
(free to use, no attribution required; not to be redistributed or sold on a standalone basis). Each clip was cut to
20 s and re-encoded to 640x360. The clips are stored privately in the project's AWS Amplify Storage bucket, served
only inside the dashboard, and not committed to the repository.

| Clip file | Location | Source page |
|---|---|---|
| pexels-35549732-karachi | Karachi, Pakistan | https://www.pexels.com/video/busy-karachi-road-with-motorcyclists-and-traffic-35549732/ |
| pexels-41334808-dhaka-rickshaws | Dhaka, Bangladesh | https://www.pexels.com/video/bustling-urban-intersection-with-rickshaws-41334808/ |
| pixabay-153283-kolkata | Kolkata, India | https://pixabay.com/videos/road-cars-traffic-urban-kolkata-153283/ |
| pixabay-8698-india-crossroads | India | https://pixabay.com/videos/india-crossroads-traffic-busy-road-8698/ |
| pixabay-84223-india-intersection | India | https://pixabay.com/videos/india-street-traffic-intersection-84223/ |
| pixabay-84224-autorickshaw | India | https://pixabay.com/videos/traffic-jam-auto-rickshaw-tuk-tuk-84224/ |

Earlier versions used Mixkit clips (Mixkit Stock Video Free License); they were replaced on 2 January 2027 because
they were mostly aerial shots of Western cities. The dashboard labels every demo feed "Demo feed"; the clips are not
from the junctions they are assigned to, whose names are simulated monitoring locations.

## Detection model (Ultralytics YOLOE)

The worker and the offline precompute use the pretrained **YOLOE-11S/11L-seg** weights published by Ultralytics
under **AGPL-3.0** (Ultralytics also offers an enterprise licence). The weights are downloaded at setup
(`python -m tos_worker.export_model`) and are not stored in this repository. No training or fine-tuning was done.
The detections shown on the dashboard (`demo/detections/*.json`) are outputs of the model, not the model itself.

## Map data

Map tiles: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL), shown on the map. The
dashboard uses the standard tile servers at demonstration volume, within the OSM tile usage policy.

## Main libraries

| Component | Licence |
|---|---|
| React, React Router, Vite, Tailwind CSS, Express, recharts, pdf-lib, serverless-http | MIT |
| Leaflet / react-leaflet | BSD-2-Clause / Hippocratic-2.1 |
| lucide-react (icons) | ISC |
| AWS Amplify JS, AWS SDK for JavaScript, aws-jwt-verify, aws-cdk-lib | Apache-2.0 |
| Ultralytics (YOLOE), ByteTrack implementation in Ultralytics | AGPL-3.0 |
| OpenVINO, OpenCV | Apache-2.0 |
| SUMO / TraCI | EPL-2.0 |
| Firebase emulators / firebase-admin (local tests only) | Apache-2.0 |

Full licence texts are in each package's distribution (`node_modules/*/LICENSE`, Python site-packages).

## Project licence - decision needed

The repository has no LICENSE file, so by default all rights are reserved by the authors. Because the worker
imports Ultralytics (AGPL-3.0), distributing the worker (or offering it over a network) requires providing its
source under AGPL-compatible terms. If the team publishes the project under an open-source licence, AGPL-3.0
(or GPL-3.0-compatible) keeps the worker compliant; the dashboard and API do not depend on Ultralytics.
