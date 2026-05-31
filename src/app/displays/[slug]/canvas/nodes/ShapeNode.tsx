'use client';
import { Handle, Position, NodeResizer, type NodeProps } from '@xyflow/react';
import { renderShapePath, type ShapeType } from '@/lib/canvas/shape-paths';
import type { ElementNodeData } from '@/lib/canvas/db-to-flow';

export function ShapeNode({ data, selected }: NodeProps) {
  const { label, style, shapeType } = data as ElementNodeData;
  const fill = (style.fill as string) ?? 'transparent';
  const stroke = (style.stroke as string) ?? '#374151';
  const strokeWidth = (style.strokeWidth as number) ?? 1.5;
  const opacity = (style.opacity as number) ?? 1;
  const fontSize = (style.fontSize as number) ?? 12;

  return (
    <>
      <NodeResizer
        isVisible={selected}
        minWidth={20}
        minHeight={20}
        handleStyle={{ width: 8, height: 8, borderRadius: 2, background: '#3B82F6', border: '1px solid #fff' }}
        lineStyle={{ borderColor: '#3B82F6' }}
      />

      {/* Connection handles — 4 anchor points, visible on hover via CSS */}
      <Handle type="source" position={Position.Top} id="top" style={{ background: '#3B82F6' }} />
      <Handle type="source" position={Position.Right} id="right" style={{ background: '#3B82F6' }} />
      <Handle type="source" position={Position.Bottom} id="bottom" style={{ background: '#3B82F6' }} />
      <Handle type="source" position={Position.Left} id="left" style={{ background: '#3B82F6' }} />

      {/* Shape SVG */}
      <svg
        width="100%"
        height="100%"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        style={{ display: 'block', opacity }}
      >
        <g fill={fill} stroke={stroke} strokeWidth={strokeWidth} vectorEffect="non-scaling-stroke">
          {renderShapePath(shapeType as ShapeType)}
        </g>
        {label && (
          <text
            x="50"
            y="50"
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={fontSize}
            fill={stroke}
            style={{ userSelect: 'none', pointerEvents: 'none' }}
          >
            {label}
          </text>
        )}
      </svg>
    </>
  );
}
