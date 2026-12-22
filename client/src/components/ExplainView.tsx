import React, { useState } from 'react';
import { Box, Chip, LinearProgress, Paper, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';

interface ExplainNode {
  'Node Type': string;
  'Relation Name'?: string;
  Alias?: string;
  'Actual Total Time'?: number;
  'Actual Rows'?: number;
  'Plan Rows'?: number;
  'Total Cost'?: number;
  'Shared Hit Blocks'?: number;
  'Shared Read Blocks'?: number;
  Filter?: string;
  'Index Name'?: string;
  Plans?: ExplainNode[];
}

interface ExplainViewProps {
  planData: { plan: Record<string, unknown>; analyze: boolean; sql: string };
}

const PlanTreeNode: React.FC<{ node: ExplainNode; maxTime: number; depth?: number }> = ({ node, maxTime, depth = 0 }) => {
  const actualMs = Number(node['Actual Total Time'] ?? 0);
  const pct = maxTime > 0 ? Math.min(100, (actualMs / maxTime) * 100) : 0;
  const isSeqScan = node['Node Type'] === 'Seq Scan';

  return (
    <Box sx={{ pl: depth > 0 ? 2.5 : 0, borderLeft: depth > 0 ? '1px solid' : 'none', borderColor: 'divider', ml: depth > 0 ? 1 : 0, mt: 0.75 }}>
      <Paper variant="outlined" sx={{ p: 1 }}>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
          <Typography variant="subtitle2" fontWeight={700} color={isSeqScan ? 'warning.main' : 'primary.main'}>
            {node['Node Type']}
          </Typography>
          {node['Relation Name'] && (
            <Chip
              label={`${node['Relation Name']}${node['Index Name'] ? ` (${node['Index Name']})` : ''}`}
              size="small"
              sx={{ height: 19, fontSize: '11px', fontFamily: '"JetBrains Mono", monospace' }}
            />
          )}
          {node['Actual Total Time'] !== undefined && (
            <Chip
              label={`${actualMs.toFixed(3)} ms`}
              size="small"
              color={pct > 60 ? 'warning' : 'default'}
              variant="outlined"
              sx={{ height: 19, fontSize: '10.5px', fontFamily: '"JetBrains Mono", monospace' }}
            />
          )}
          <Typography variant="caption" sx={{ fontFamily: '"JetBrains Mono", monospace', color: 'text.secondary' }}>
            rows: {node['Actual Rows'] ?? '—'} (est {node['Plan Rows'] ?? '—'}) · cost: {node['Total Cost'] ?? '—'}
          </Typography>
          {(node['Shared Hit Blocks'] !== undefined || node['Shared Read Blocks'] !== undefined) && (
            <Typography variant="caption" sx={{ fontFamily: '"JetBrains Mono", monospace', color: 'text.secondary' }}>
              buf hit/read: {node['Shared Hit Blocks'] ?? 0}/{node['Shared Read Blocks'] ?? 0}
            </Typography>
          )}
        </Stack>
        {node.Filter && (
          <Typography variant="caption" sx={{ display: 'block', mt: 0.5, fontFamily: '"JetBrains Mono", monospace', opacity: 0.85 }}>
            Filter: {node.Filter}
          </Typography>
        )}
        {maxTime > 0 && (
          <LinearProgress
            variant="determinate"
            value={pct}
            color={pct > 60 ? 'warning' : 'primary'}
            sx={{ mt: 0.6, height: 4, borderRadius: 2 }}
          />
        )}
      </Paper>
      {node.Plans?.map((child, idx) => (
        <PlanTreeNode key={idx} node={child} maxTime={maxTime} depth={depth + 1} />
      ))}
    </Box>
  );
};

export const ExplainView: React.FC<ExplainViewProps> = ({ planData }) => {
  const [mode, setMode] = useState<'tree' | 'json'>('tree');
  const root = planData.plan?.Plan as ExplainNode | undefined;
  const execTime = Number(planData.plan?.['Execution Time'] ?? root?.['Actual Total Time'] ?? 0);
  const planTime = Number(planData.plan?.['Planning Time'] ?? 0);

  return (
    <Box data-testid="explain-view" sx={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        sx={{ px: 1.5, py: 0.75, borderBottom: '1px solid', borderColor: 'divider' }}
      >
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="subtitle2">EXPLAIN {planData.analyze ? 'ANALYZE' : 'PLAN'}</Typography>
          <Chip label={`Plan: ${planTime.toFixed(2)} ms`} size="small" sx={{ height: 20, fontSize: '11px' }} />
          <Chip label={`Exec: ${execTime.toFixed(2)} ms`} size="small" color="primary" sx={{ height: 20, fontSize: '11px' }} />
        </Stack>
        <ToggleButtonGroup size="small" value={mode} exclusive onChange={(_, v) => v && setMode(v)}>
          <ToggleButton value="tree" sx={{ py: 0.2, px: 1.2, fontSize: '11px' }}>
            Plan Tree
          </ToggleButton>
          <ToggleButton value="json" sx={{ py: 0.2, px: 1.2, fontSize: '11px' }}>
            JSON
          </ToggleButton>
        </ToggleButtonGroup>
      </Stack>
      <Box sx={{ flex: 1, overflow: 'auto', p: 1.5 }}>
        {mode === 'tree' && root ? (
          <PlanTreeNode node={root} maxTime={execTime} />
        ) : (
          <Box component="pre" sx={{ m: 0, fontFamily: '"JetBrains Mono", monospace', fontSize: 12 }}>
            {JSON.stringify(planData.plan, null, 2)}
          </Box>
        )}
      </Box>
    </Box>
  );
};
