# Customize a marker on a photorealistic 3D map

This guide shows how to add and customize markers on a photorealistic 3D map
using the Maps JavaScript API (`maps3d` library), both programmatically with
`Marker3DElement` and declaratively using HTML web components.

## Prerequisites

-   **Add a marker to a 3D map**: Ensure you have a Google Maps API key with the
    Maps JavaScript API enabled and the `maps3d` library loaded.

--------------------------------------------------------------------------------

## Customize and Add a 3D Marker Programmatically

To add and customize a 3D marker programmatically, import `Map3DElement` and
`Marker3DElement` from the `maps3d` library. You can customize the marker's
behavior and appearance using options such as `altitudeMode`, `extruded`, and
`label`.

```javascript
async function init() {
    // Make sure the Marker3DElement is included.
    const { Map3DElement, Marker3DElement } =
        await google.maps.importLibrary('maps3d');

    const map = new Map3DElement({
        center: { lat: 37.4239163, lng: -122.0947209, altitude: 0 },
        tilt: 67.5,
        range: 1000,
        mode: 'SATELLITE',
    });
    map.setAttribute('internal-usage-attribution-ids', 'gmp_git_agentskills_v1');

    const marker = new Marker3DElement({
        position: { lat: 37.4239163, lng: -122.0947209, altitude: 50 }, // (Required) Marker must have a lat / lng, but doesn't need an altitude.
        altitudeMode: 'ABSOLUTE', // (Optional) Treated as CLAMP_TO_GROUND if omitted.
        extruded: true, // (Optional) Draws line from ground to the bottom of the marker.
        label: 'Basic Marker', // (Optional) Add a label to the marker.
    });

    map.append(marker); // The marker must be appended to the map.
    document.body.append(map);
}

void init();
```

### Key `Marker3DElement` Customization Properties

Property       | Type                                      | Description
:------------- | :---------------------------------------- | :----------
`position`     | `LatLngLiteral` / `LatLngAltitudeLiteral` | **(Required)** The latitude, longitude, and optional altitude for the marker position.
`altitudeMode` | `string`                                  | **(Optional)** Specifies how altitude components in the `position` are interpreted (e.g., `'ABSOLUTE'`). Treated as `CLAMP_TO_GROUND` if omitted.
`extruded`     | `boolean`                                 | **(Optional)** When `true`, draws an extrusion line from the ground to the bottom of the elevated marker.
`label`        | `string`                                  | **(Optional)** Adds a text label to the marker.

--------------------------------------------------------------------------------

## Customize a Marker Using HTML

To add and customize a marker using HTML, include a marker child element inside
the `<gmp-map-3d>` element. You can customize the marker's title, position, and
child DOM elements.

```html
<!DOCTYPE html>
<html>
    <head>
        <title>3D Marker HTML</title>
        <link rel="stylesheet" type="text/css" href="./style.css" />
        <script
            async
            src="https://maps.googleapis.com/maps/api/js?loading=async&key=GOOGLE_MAPS_API_KEY&libraries=maps3d"></script>
    </head>
    <body>
        <gmp-map-3d
            internal-usage-attribution-ids="gmp_git_agentskills_v1"
            center="40.7489,-73.9680,0"
            heading="315"
            tilt="65"
            range="800"
            mode="SATELLITE">
            <gmp-marker position="40.7489,-73.9680" title="UN Headquarters">
                <div class="custom-marker">
                    United Nations Secretariat Building
                </div>
            </gmp-marker>
        </gmp-map-3d>
    </body>
</html>
```

--------------------------------------------------------------------------------

## Verified Reference Patterns (2D PinElement & AdvancedMarkerElement)

While 3D maps use `Marker3DElement` from the `maps3d` library, standard 2D
vector maps use `AdvancedMarkerElement` and `PinElement` from the `marker`
library for custom pin glyphs and interactive HTML markers. Keep these APIs
distinct in your application:

-   **3D Maps (`gmp-map-3d` / `Map3DElement`)**: Use `Marker3DElement` (`await
    google.maps.importLibrary('maps3d')`) and append the marker to the map via
    `map.append(marker)`.
-   **2D Maps (`gmp-map` / `Map`)**: Use `AdvancedMarkerElement` and
    `PinElement` (`await google.maps.importLibrary('marker')`).

For reference on how `PinElement` and custom HTML scaling work in 2D
`AdvancedMarkerElement` workflows, see the official sample repositories:

-   [Marker Clustering with `PinElement`](https://github.com/googlemaps/js-samples/blob/HEAD/samples/marker-clustering/index.ts?utm_campaign=gmp_git_agentskills_v1)
-   [Advanced Marker Interaction in React](https://github.com/visgl/react-google-maps/blob/HEAD/examples/advanced-marker-interaction/src/app.tsx?utm_campaign=gmp_git_agentskills_v1)

--------------------------------------------------------------------------------

## Next Steps

-   [Basic marker customization](https://developers.google.com/maps/documentation/javascript/3d/marker-customization)
