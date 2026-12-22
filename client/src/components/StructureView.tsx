import React, { useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  Typography,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import KeyIcon from '@mui/icons-material/Key';
import LinkIcon from '@mui/icons-material/Link';
import type { ColumnInfo } from '../types';

interface StructureViewProps {
  schema: string;
  name: string;
  kind: string;
  columns: ColumnInfo[];
  foreignKeys: Array<{
    name: string;
    column_name: string;
    foreign_schema: string;
    foreign_table: string;
    foreign_column: string;
  }>;
  constraints: Array<{ name: string; type: string; definition: string }>;
  indexes: Array<{ name: string; isUnique: boolean; isPrimary: boolean; definition: string; size: string }>;
  triggers: Array<{ name: string; definition: string }>;
  stats: { tableSize: string; indexSize: string; totalSize: string; estimatedRows: number; comment: string | null } | null;
  ddl: string;
  onOpenDdlInEditor: (ddl: string) => void;
  onNotify: (msg: string, severity?: 'success' | 'info') => void;
}

export const StructureView: React.FC<StructureViewProps> = ({
  schema,
  name,
  kind,
  columns,
  foreignKeys,
  constraints,
  indexes,
  triggers,
  stats,
  ddl,
  onOpenDdlInEditor,
  onNotify,
}) => {
  const [tab, setTab] = useState(columns.length > 0 ? 0 : 4);

  return (
    <Box data-testid="structure-view" sx={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        sx={{ px: 1.5, py: 0.75, borderBottom: '1px solid', borderColor: 'divider' }}
      >
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="subtitle2" fontFamily='"JetBrains Mono", monospace'>
            {schema}.{name}
          </Typography>
          <Chip label={kind.replace('_', ' ')} size="small" color="primary" variant="outlined" sx={{ height: 20, fontSize: '10.5px' }} />
          {stats && (
            <>
              <Chip label={`Total: ${stats.totalSize}`} size="small" sx={{ height: 20, fontSize: '10.5px' }} />
              <Chip label={`Index: ${stats.indexSize}`} size="small" sx={{ height: 20, fontSize: '10.5px' }} />
              <Chip label={`~${stats.estimatedRows} rows`} size="small" sx={{ height: 20, fontSize: '10.5px' }} />
            </>
          )}
        </Stack>
        <Stack direction="row" spacing={0.75}>
          <Button
            startIcon={<ContentCopyIcon sx={{ fontSize: 14 }} />}
            onClick={() => {
              navigator.clipboard?.writeText(ddl);
              onNotify('DDL copied to clipboard', 'info');
            }}
          >
            Copy DDL
          </Button>
          <Button variant="outlined" startIcon={<OpenInNewIcon sx={{ fontSize: 14 }} />} onClick={() => onOpenDdlInEditor(ddl)}>
            Open in SQL
          </Button>
        </Stack>
      </Stack>

      <Tabs
        value={tab}
        onChange={(_, v) => setTab(v)}
        sx={{ minHeight: 34, px: 1, borderBottom: '1px solid', borderColor: 'divider', '& .MuiTab-root': { minHeight: 34, py: 0.25 } }}
      >
        <Tab label={`Columns (${columns.length})`} />
        <Tab label={`Indexes (${indexes.length})`} />
        <Tab label={`Foreign Keys (${foreignKeys.length})`} />
        <Tab label={`Constraints & Triggers (${constraints.length + triggers.length})`} />
        <Tab label="DDL" />
      </Tabs>

      <Box sx={{ flex: 1, overflow: 'auto', p: 1 }}>
        {tab === 0 && (
          <TableContainer component={Paper} variant="outlined">
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  <TableCell>#</TableCell>
                  <TableCell>Column</TableCell>
                  <TableCell>Type</TableCell>
                  <TableCell>Nullable</TableCell>
                  <TableCell>Default</TableCell>
                  <TableCell>Keys</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {columns.map((c) => (
                  <TableRow key={c.name} hover>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', opacity: 0.6 }}>{c.ordinalPosition}</TableCell>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', fontWeight: 600 }}>{c.name}</TableCell>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', color: 'secondary.main' }}>{c.dataType}</TableCell>
                    <TableCell>{c.isNullable ? 'YES' : 'NO'}</TableCell>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', opacity: 0.8 }}>{c.defaultValue ?? '—'}</TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={0.5}>
                        {c.isPrimaryKey && <Chip icon={<KeyIcon sx={{ fontSize: 12 }} />} label="PK" size="small" color="warning" sx={{ height: 18, fontSize: '10px' }} />}
                        {c.isForeignKey && <Chip icon={<LinkIcon sx={{ fontSize: 12 }} />} label="FK" size="small" color="info" sx={{ height: 18, fontSize: '10px' }} />}
                      </Stack>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}

        {tab === 1 && (
          <TableContainer component={Paper} variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Index Name</TableCell>
                  <TableCell>Flags</TableCell>
                  <TableCell>Size</TableCell>
                  <TableCell>Definition</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {indexes.map((ix) => (
                  <TableRow key={ix.name} hover>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', fontWeight: 600 }}>{ix.name}</TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={0.5}>
                        {ix.isPrimary && <Chip label="PRIMARY" size="small" color="warning" sx={{ height: 18, fontSize: '10px' }} />}
                        {ix.isUnique && <Chip label="UNIQUE" size="small" color="primary" sx={{ height: 18, fontSize: '10px' }} />}
                      </Stack>
                    </TableCell>
                    <TableCell>{ix.size}</TableCell>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '11.5px' }}>{ix.definition}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}

        {tab === 2 && (
          <TableContainer component={Paper} variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Constraint</TableCell>
                  <TableCell>Column</TableCell>
                  <TableCell>References</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {foreignKeys.map((fk) => (
                  <TableRow key={`${fk.name}-${fk.column_name}`} hover>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace' }}>{fk.name}</TableCell>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', fontWeight: 600 }}>{fk.column_name}</TableCell>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', color: 'primary.main' }}>
                      {fk.foreign_schema}.{fk.foreign_table}({fk.foreign_column})
                    </TableCell>
                  </TableRow>
                ))}
                {foreignKeys.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={3} align="center" sx={{ py: 2, opacity: 0.6 }}>
                      No foreign keys defined
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        )}

        {tab === 3 && (
          <Stack spacing={1.5}>
            <TableContainer component={Paper} variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Constraint</TableCell>
                    <TableCell>Type</TableCell>
                    <TableCell>Definition</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {constraints.map((c) => (
                    <TableRow key={c.name} hover>
                      <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace' }}>{c.name}</TableCell>
                      <TableCell>{c.type}</TableCell>
                      <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace' }}>{c.definition}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            {triggers.length > 0 && (
              <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Trigger</TableCell>
                      <TableCell>Definition</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {triggers.map((t) => (
                      <TableRow key={t.name} hover>
                        <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', fontWeight: 600 }}>{t.name}</TableCell>
                        <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace' }}>{t.definition}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Stack>
        )}

        {tab === 4 && (
          <Paper
            variant="outlined"
            component="pre"
            data-testid="ddl-code-block"
            sx={{
              m: 0,
              p: 1.5,
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: '12.5px',
              lineHeight: 1.6,
              overflow: 'auto',
              whiteSpace: 'pre-wrap',
            }}
          >
            {ddl}
          </Paper>
        )}
      </Box>
    </Box>
  );
};
