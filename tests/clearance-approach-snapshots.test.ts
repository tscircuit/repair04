import { expect, test } from "bun:test"
import "bun-match-svg"
import { segmentToBoundsMinDistance } from "@tscircuit/math-utils"
import { getSvgFromGraphicsObject, type Point } from "graphics-debug"
import type {
  HighDensityRoute,
  SimpleRouteJson,
} from "high-density-repair03/lib"
import { extractRepairRegion, FindClearancePathSolver } from "../lib"
import {
  type PerformanceGraphic,
  projectVisual,
  visualText,
} from "./fixtures/performanceVisual"

type PathInput = ConstructorParameters<typeof FindClearancePathSolver>[0]
type Path = HighDensityRoute["route"]
type Project = (point: Point) => Point

const bounds = { minX: -5, maxX: 5, minY: -5, maxY: 5 }
const traceThickness = 0.15
const traceClearance = 0.1
const inputColor = "#64748b"
const outputColor = "#047857"
const edgeColor = "#92400e"
const canvas = { width: 920, height: 400 }
const plot = { x: 32, y: 109, width: 856, height: 230 }

function makePathInput(srj: SimpleRouteJson, existingPath: Path): PathInput {
  return {
    srj,
    bounds: srj.bounds,
    start: existingPath[0]!,
    end: existingPath.at(-1)!,
    existingPath,
    routes: [
      {
        connectionName: "signal",
        traceThickness,
        viaDiameter: 0.3,
        route: existingPath,
        vias: [],
      },
    ],
    routeIndex: 0,
    traceThickness,
    traceClearance,
    viaClearance: 0.1,
    allowLayerChanges: false,
  }
}

function exampleGraphic(
  title: string,
  subtitle: string,
  output: Path | null,
): PerformanceGraphic {
  const graphics: PerformanceGraphic = {
    coordinateSystem: "screen",
    rects: [
      {
        center: { x: canvas.width / 2, y: canvas.height / 2 },
        width: canvas.width,
        height: canvas.height,
        fill: "transparent",
        stroke: "none",
      },
      {
        center: { x: plot.x + plot.width / 2, y: plot.y + plot.height / 2 },
        width: plot.width,
        height: plot.height,
        fill: "transparent",
        stroke: "#cbd5e1",
      },
    ],
    lines: [],
    circles: [],
    texts: [],
    arrows: [],
  }
  visualText(graphics, 32, 38, title, 27)
  visualText(graphics, 32, 75, subtitle, 16, "#475569")
  visualText(
    graphics,
    666,
    38,
    output ? "Route returned" : "No route returned",
    19,
    output ? outputColor : "#b45309",
  )
  return graphics
}

function drawPaths(
  graphics: PerformanceGraphic,
  project: Project,
  input: Path,
  output: Path | null,
): void {
  const pixelsPerMm = project({ x: 1, y: 0 }).x - project({ x: 0, y: 0 }).x
  graphics.lines.push({
    points: input.map(project),
    strokeColor: inputColor,
    strokeWidth: 2,
    strokeDash: "8 6",
  })
  if (output) {
    graphics.lines.push({
      points: output.map(project),
      strokeColor: outputColor,
      strokeWidth: traceThickness * pixelsPerMm,
    })
  }
  graphics.lines.push(
    {
      points: [
        { x: 44, y: 369 },
        { x: 78, y: 369 },
      ],
      strokeColor: inputColor,
      strokeWidth: 2,
      strokeDash: "8 6",
    },
    {
      points: [
        { x: 225, y: 369 },
        { x: 259, y: 369 },
      ],
      strokeColor: outputColor,
      strokeWidth: 5,
    },
  )
  visualText(graphics, 88, 369, "Input trace", 16, "#475569")
  visualText(graphics, 269, 369, "Returned copper", 16, "#475569")
}

function toSvg(graphics: PerformanceGraphic): string {
  return getSvgFromGraphicsObject(graphics, {
    backgroundColor: "white",
    svgWidth: canvas.width,
    svgHeight: canvas.height,
  }).replace(/[ \t]+$/gm, "")
}

test("snapshot of a clearance search with a blocked terminal approach", async () => {
  const terminal = { x: -3, y: 0, z: 0, pcb_port_id: "port" }
  const approach = { x: -2, y: 0, z: 0 }
  const end = { x: 3, y: 0, z: 0 }
  const existingPath = [terminal, approach, { x: 0, y: 0, z: 0 }, end]
  // An asymmetric obstacle gives the two detours different lengths.
  const keepout = { center: { x: 0, y: 0.2 }, width: 1, height: 1 }
  const srj: SimpleRouteJson = {
    bounds,
    connections: [],
    layerCount: 2,
    minTraceWidth: traceThickness,
    obstacles: [
      {
        type: "oval",
        shape: "circle",
        center: terminal,
        width: 0.6,
        height: 0.6,
        layers: ["top", "bottom"],
        connectedTo: [],
      },
      {
        ...keepout,
        type: "rect",
        layers: ["top", "bottom"],
        connectedTo: [],
      },
    ],
  }
  const solver = new FindClearancePathSolver({
    ...makePathInput(srj, existingPath),
    preserveBlockedAnchorApproaches: true,
  })
  solver.solve()
  const output = solver.getOutput()
  expect(output?.slice(0, 2)).toEqual([terminal, approach])
  expect(output?.at(-1)).toEqual(end)
  const obstacleBounds = {
    minX: keepout.center.x - keepout.width / 2,
    maxX: keepout.center.x + keepout.width / 2,
    minY: keepout.center.y - keepout.height / 2,
    maxY: keepout.center.y + keepout.height / 2,
  }
  expect(
    output
      ?.slice(2)
      .every(
        (point, index) =>
          point.z === 0 &&
          segmentToBoundsMinDistance(
            output[index + 1]!,
            point,
            obstacleBounds,
          ) >=
            traceClearance + traceThickness / 2 - 1e-9,
      ),
  ).toBe(true)

  const project = projectVisual(
    { minX: -3.85, maxX: 3.85, minY: -1.1, maxY: 1.1 },
    plot.x,
    plot.y,
    plot.width,
    plot.height,
  )
  const scale = project({ x: 1, y: 0 }).x - project({ x: 0, y: 0 }).x
  const graphics = exampleGraphic(
    "Blocked terminal approach",
    "The search must keep the existing approach and route around the rectangular keepout.",
    output,
  )
  graphics.circles.push({
    center: project(terminal),
    radius: 0.3 * scale,
    fill: "#fee2e2",
    stroke: "#b45309",
  })
  graphics.rects.push({
    center: project(keepout.center),
    width: keepout.width * scale,
    height: keepout.height * scale,
    fill: "#e2e8f0",
    stroke: "#475569",
  })
  drawPaths(graphics, project, existingPath, output)
  visualText(graphics, project(terminal).x - 34, 160, "Terminal")
  visualText(graphics, project(approach).x - 50, 260, "Existing approach")
  visualText(graphics, project(keepout.center).x - 45, 132, "Keepout")
  visualText(graphics, project(end).x - 30, 160, "End")
  await expect(toSvg(graphics)).toMatchSvgSnapshot(
    import.meta.path,
    "blocked-terminal",
  )
})

test("snapshot of a clearance search beside a physical board edge", async () => {
  const edgeClearance = 0.2
  const start = { x: -2, y: -4.7, z: 0 }
  const end = { x: 2, y: -4.7, z: 0 }
  const existingPath = [start, end]
  const srj: SimpleRouteJson = {
    bounds,
    connections: [],
    layerCount: 2,
    minTraceWidth: traceThickness,
    minBoardEdgeClearance: edgeClearance,
    obstacles: [],
  }
  const regional = extractRepairRegion({ srj, routes: [], bounds })
  const solver = new FindClearancePathSolver({
    ...makePathInput(regional.srj, existingPath),
    bounds: regional.contextBounds,
    useExactBoardEdgeClearance: true,
  })
  solver.solve()
  const output = solver.getOutput()
  expect(output).toEqual(existingPath)

  const viewport = { minX: -2.55, maxX: 2.55, minY: -5.38, maxY: -4 }
  const project = projectVisual(
    viewport,
    plot.x,
    plot.y,
    plot.width,
    plot.height,
  )
  const leftEdge = project({ x: viewport.minX, y: bounds.minY })
  const rightEdge = project({ x: viewport.maxX, y: bounds.minY })
  const limit = project({ x: viewport.minX, y: bounds.minY + edgeClearance })
  const copperGap = start.y - bounds.minY - traceThickness / 2
  expect(copperGap).toBeGreaterThanOrEqual(edgeClearance)
  const graphics = exampleGraphic(
    "Clearance beside a board edge",
    `Candidate copper gap ${copperGap.toFixed(3)} mm · Required edge clearance ${edgeClearance.toFixed(3)} mm`,
    output,
  )
  graphics.rects.push({
    center: { x: canvas.width / 2, y: (leftEdge.y + limit.y) / 2 },
    width: rightEdge.x - leftEdge.x,
    height: leftEdge.y - limit.y,
    fill: "#fef3c7",
    stroke: "none",
  })
  graphics.lines.push(
    {
      points: [leftEdge, rightEdge],
      strokeColor: "#334155",
      strokeWidth: 2,
    },
    {
      points: [limit, { x: rightEdge.x, y: limit.y }],
      strokeColor: edgeColor,
      strokeWidth: 1.5,
      strokeDash: "7 5",
    },
  )
  drawPaths(graphics, project, existingPath, output)
  visualText(
    graphics,
    57,
    (leftEdge.y + limit.y) / 2,
    "Declared keepout",
    15,
    edgeColor,
  )
  visualText(
    graphics,
    57,
    leftEdge.y + 25,
    "Physical board edge",
    15,
    "#475569",
  )
  await expect(toSvg(graphics)).toMatchSvgSnapshot(
    import.meta.path,
    "board-edge",
  )
})
