'use client';
import React from 'react';

// All shapes render in a viewBox="0 0 100 100" SVG with preserveAspectRatio="none".
// Stroke and fill are applied by ShapeNode from the element style.

export type ShapeType =
  | 'rect' | 'rounded-rect' | 'square' | 'circle' | 'ellipse'
  | 'diamond' | 'triangle' | 'parallelogram' | 'trapezoid' | 'hexagon'
  | 'cylinder' | 'arrow' | 'line' | 'cloud';

export const SHAPE_TYPES: ShapeType[] = [
  'rect', 'rounded-rect', 'square', 'circle', 'ellipse',
  'diamond', 'triangle', 'parallelogram', 'trapezoid', 'hexagon',
  'cylinder', 'arrow', 'line', 'cloud',
];

export const SHAPE_LABELS: Record<ShapeType, string> = {
  rect: 'Rect', 'rounded-rect': 'Rounded Rect', square: 'Square',
  circle: 'Circle', ellipse: 'Ellipse', diamond: 'Diamond',
  triangle: 'Triangle', parallelogram: 'Parallelogram', trapezoid: 'Trapezoid',
  hexagon: 'Hexagon', cylinder: 'Cylinder', arrow: 'Arrow',
  line: 'Line', cloud: 'Cloud',
};

export function renderShapePath(type: ShapeType): React.ReactElement {
  switch (type) {
    case 'rect':
    case 'square':
      return <rect x="1" y="1" width="98" height="98" />;
    case 'rounded-rect':
      return <rect x="1" y="1" width="98" height="98" rx="12" ry="12" />;
    case 'circle':
    case 'ellipse':
      return <ellipse cx="50" cy="50" rx="49" ry="49" />;
    case 'diamond':
      return <polygon points="50,1 99,50 50,99 1,50" />;
    case 'triangle':
      return <polygon points="50,1 99,99 1,99" />;
    case 'parallelogram':
      return <polygon points="25,1 99,1 75,99 1,99" />;
    case 'trapezoid':
      return <polygon points="20,1 80,1 99,99 1,99" />;
    case 'hexagon':
      return <polygon points="50,1 99,26 99,74 50,99 1,74 1,26" />;
    case 'cylinder':
      return (
        <>
          <rect x="1" y="18" width="98" height="64" />
          <ellipse cx="50" cy="18" rx="49" ry="17" />
          <ellipse cx="50" cy="82" rx="49" ry="17" />
        </>
      );
    case 'arrow':
      return <polygon points="1,30 65,30 65,5 99,50 65,95 65,70 1,70" />;
    case 'line':
      return <line x1="1" y1="1" x2="99" y2="99" />;
    case 'cloud':
      return (
        <path d="M20,75 C5,75 5,58 15,55 C12,42 22,35 33,38 C38,25 52,22 60,32 C68,22 82,25 83,38 C93,40 96,58 82,60 C88,72 80,80 70,78 C65,85 52,87 48,78 C38,85 18,82 20,75 Z" />
      );
  }
}
