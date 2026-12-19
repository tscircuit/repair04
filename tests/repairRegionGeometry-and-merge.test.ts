import { expect, test } from "bun:test"
import type {
  HighDensityRoute,
  SimplifiedPcbTrace,
} from "high-density-repair03/lib"
import { extractFixedTraceContext } from "../lib/extractFixedTraceContext"
import { mergeRepairRegion } from "../lib/mergeRepairRegion"
import {
  getRepairSourceSpan,
  getRepairSourceStateKey,
  getSegmentBoundsInterval,
  REGION_EPSILON,
} from "../lib/repairRegionGeometry"
import type { ExtractedRepairRegion } from "../lib/repairRegionTypes"

test("getRepairSourceSpan handles empty routes and avoids duplicating vertices near integer boundaries", () => {
  const emptyRoute: HighDensityRoute = {
    connectionName: "net_empty",
    traceThickness: 0.15,
    viaDiameter: 0.3,
    route: [],
    vias: [],
  }
  expect(getRepairSourceSpan(emptyRoute, 0, 0)).toHaveLength(0)

  const route: HighDensityRoute = {
    connectionName: "net_span",
    traceThickness: 0.15,
    viaDiameter: 0.3,
    route: [
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
    ],
    vias: [],
  }
  const span = getRepairSourceSpan(route, 1 - REGION_EPSILON / 2, 2)
  expect(span).toEqual([
    { x: 1, y: 0, z: 0 },
    { x: 2, y: 0, z: 0 },
  ])
})

test("getSegmentBoundsInterval returns undefined for non-finite coordinates or bounds", () => {
  const bounds = { minX: 0, maxX: 10, minY: 0, maxY: 10 }
  expect(
    getSegmentBoundsInterval({ x: Number.NaN, y: 5 }, { x: 5, y: 5 }, bounds),
  ).toBeUndefined()
  expect(
    getSegmentBoundsInterval({ x: 5, y: 5 }, { x: 5, y: Number.NaN }, bounds),
  ).toBeUndefined()
  expect(
    getSegmentBoundsInterval(
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { minX: Number.NaN, maxX: 10, minY: 0, maxY: 10 },
    ),
  ).toBeUndefined()
})

test("mergeRepairRegion removes replaced vias within REGION_EPSILON instead of exact string matching", () => {
  const source: HighDensityRoute = {
    connectionName: "net_via",
    traceThickness: 0.15,
    viaDiameter: 0.3,
    route: [
      { x: 0, y: 0, z: 0 },
      { x: 5, y: 0, z: 0 },
      { x: 5, y: 0, z: 1 },
      { x: 10, y: 0, z: 1 },
    ],
    vias: [{ x: 5, y: 0 }],
  }

  const originalFragment: HighDensityRoute = {
    ...structuredClone(source),
    vias: [{ x: 5 + 1e-12, y: 0 }],
  }
  const repairedFragment: HighDensityRoute = {
    ...structuredClone(source),
    route: [
      { x: 0, y: 0, z: 0 },
      { x: 6, y: 0, z: 0 },
      { x: 6, y: 0, z: 1 },
      { x: 10, y: 0, z: 1 },
    ],
    vias: [{ x: 6, y: 0 }],
  }

  const bounds = { minX: 0, maxX: 10, minY: -5, maxY: 5 }
  const region: ExtractedRepairRegion = {
    srj: {
      layerCount: 2,
      minTraceWidth: 0.15,
      bounds,
      obstacles: [],
      connections: [],
    },
    routes: [originalFragment],
    routeMappings: [
      {
        sourceRouteIndex: 0,
        start: { segmentIndex: 0, t: 0 },
        end: { segmentIndex: 3, t: 0 },
        sourceGeometryKey: getRepairSourceStateKey(source, 0, 3),
        originalFragment,
      },
    ],
    lockedPointIndices: [[true, false, false, true]],
    mutableBounds: { minX: 2, maxX: 8, minY: -3, maxY: 3 },
    contextBounds: bounds,
    bounds,
    boundaryMargin: 0,
  }

  const [merged] = mergeRepairRegion({
    routes: [source],
    region,
    repairedRoutes: [repairedFragment],
  })

  expect(merged!.vias).toEqual([{ x: 6, y: 0 }])
})

test("extractFixedTraceContext splits disconnected entering jumper tokens into a separate fragment", () => {
  const trace: SimplifiedPcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "trace_jumper",
    connection_name: "net_j",
    route: [
      { route_type: "wire", x: 1, y: 1, width: 0.15, layer: "top" },
      {
        route_type: "jumper",
        start: { x: -5, y: 5 },
        end: { x: 5, y: 5 },
        footprint: "0603",
        layer: "top",
      } as SimplifiedPcbTrace["route"][number],
    ],
  }

  const fragments = extractFixedTraceContext(
    [trace],
    { minX: 0, maxX: 10, minY: 0, maxY: 10 },
    0.15,
  )

  expect(fragments).toHaveLength(2)
  expect(fragments[0]!.route).toHaveLength(1)
  expect(fragments[1]!.route).toHaveLength(1)
})
