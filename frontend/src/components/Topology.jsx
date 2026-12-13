import React from 'react'
import {
  Box,
  Braces,
  GitBranch,
  Layers3,
  Network,
  Radio,
  Workflow,
} from 'lucide-react'

// The diagram uses a single scalable coordinate space for routes and nodes.
const nodes = [
  [90, 65, 'router', Workflow],
  [296, 68, 'schema', Layers3],
  [507, 79, 'config', Braces],
  [178, 156, 'api', Braces],
  [374, 173, 'engine', Box],
  [75, 246, 'auth', Radio],
  [257, 268, 'storage', Layers3],
  [492, 263, 'worker', GitBranch],
]
const edges = [
  '90,65 90,111 178,156',
  '296,68 245,68 178,156',
  '296,68 323,68 374,119 374,173',
  '507,79 467,79 374,173',
  '178,156 234,156 251,173 374,173',
  '75,246 100,246 178,168',
  '178,156 178,206 240,268 257,268',
  '257,268 279,268 374,173',
  '374,173 401,173 492,263',
]
export default function Topology() {
  return (
    <div className="topology">
      <div className="diagram-bar">
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
        <span>orbit-api / topology</span>
        <Network size={14} />
      </div>
      <svg
        viewBox="0 0 580 330"
        role="img"
        aria-label="Mock repository topology with eight connected modules"
      >
        <defs>
          <pattern
            id="grid"
            width="18"
            height="18"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="1" cy="1" r="0.8" fill="currentColor" opacity=".23" />
          </pattern>
        </defs>
        <rect width="580" height="330" fill="url(#grid)" />
        {edges.map((points, i) => (
          <polyline
            key={points}
            points={points}
            fill="none"
            stroke={i === 4 ? '#a5ef81' : i % 3 === 0 ? '#8c7abc' : '#57785e'}
            strokeWidth="1.6"
          />
        ))}
        {nodes.map(([x, y, name, Icon], i) => (
          <g
            key={name}
            transform={'translate(' + x + ' ' + y + ')'}
            className={
              i === 4 ? 'core-node' : i % 3 === 1 ? 'purple-node' : 'map-node'
            }
          >
            {i === 4 && (
              <>
                <rect
                  x="-36"
                  y="-36"
                  width="72"
                  height="72"
                  rx="16"
                  fill="none"
                  stroke="currentColor"
                  opacity=".17"
                />
                <rect
                  x="-30"
                  y="-30"
                  width="60"
                  height="60"
                  rx="13"
                  fill="none"
                  stroke="currentColor"
                  opacity=".35"
                />
              </>
            )}
            <rect
              x="-21"
              y="-21"
              width="42"
              height="42"
              rx="8"
              fill="var(--node)"
              stroke="currentColor"
            />
            <Icon x="-10" y="-10" width="20" height="20" />
            <text
              textAnchor="middle"
              y={i === 4 ? 50 : 37}
              fill="currentColor"
              fontSize="12"
            >
              {name}
            </text>
          </g>
        ))}
      </svg>
      <div className="diagram-foot">
        <span>
          <i /> Dependency map
        </span>
        <span>8 modules · mock</span>
      </div>
    </div>
  )
}
