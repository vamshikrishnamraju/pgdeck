import React from 'react';
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import type { RowDiffResult } from '../utils/analyticsUtils';
import { formatCellValue } from '../utils/workbenchUtils';

interface SnapshotDiffDialogProps {
  open: boolean;
  onClose: () => void;
  diff: RowDiffResult | null;
  columns: string[];
  snapshotLabel: string;
}

export const SnapshotDiffDialog: React.FC<SnapshotDiffDialogProps> = ({
  open,
  onClose,
  diff,
  columns,
  snapshotLabel,
}) => {
  if (!diff) return null;
  const modKeys = Object.keys(diff.modifiedCells);

  return (
    <Dialog data-testid="snapshot-diff-dialog" open={open} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle>
        <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
          <Typography variant="subtitle1" fontWeight={700}>
            Snapshot Diff ({snapshotLabel} ↔ Current)
          </Typography>
          <Stack direction="row" spacing={0.75}>
            <Chip label={`+${diff.addedRows.length} Added`} size="small" color="success" />
            <Chip label={`-${diff.removedRows.length} Removed`} size="small" color="error" />
            <Chip label={`~${diff.totalChangedCells} Modified Cells`} size="small" color="warning" />
            <Chip label={`${diff.unchangedCount} Unchanged`} size="small" variant="outlined" />
          </Stack>
        </Stack>
      </DialogTitle>
      <DialogContent dividers sx={{ maxHeight: '68vh' }}>
        {diff.addedRows.length === 0 && diff.removedRows.length === 0 && modKeys.length === 0 ? (
          <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 4 }}>
            Snapshots are identical — zero differences detected.
          </Typography>
        ) : (
          <Stack spacing={2}>
            {modKeys.length > 0 && (
              <Box>
                <Typography variant="subtitle2" fontWeight={700} gutterBottom>
                  Modified Cells
                </Typography>
                <TableContainer sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Row Key</TableCell>
                        <TableCell>Column</TableCell>
                        <TableCell>Before (A)</TableCell>
                        <TableCell>After (B)</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {modKeys.flatMap((rk) =>
                        Object.entries(diff.modifiedCells[rk]).map(([col, delta]) => (
                          <TableRow key={`${rk}-${col}`}>
                            <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace' }}>{rk}</TableCell>
                            <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', fontWeight: 600 }}>{col}</TableCell>
                            <TableCell sx={{ bgcolor: 'rgba(239,68,68,0.12)', fontFamily: '"JetBrains Mono", monospace' }}>
                              {formatCellValue(delta.before)}
                            </TableCell>
                            <TableCell sx={{ bgcolor: 'rgba(34,197,94,0.12)', fontFamily: '"JetBrains Mono", monospace' }}>
                              {formatCellValue(delta.after)}
                            </TableCell>
                          </TableRow>
                        )),
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Box>
            )}

            {diff.addedRows.length > 0 && (
              <Box>
                <Typography variant="subtitle2" fontWeight={700} color="success.main" gutterBottom>
                  Added Rows ({diff.addedRows.length})
                </Typography>
                <TableContainer sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        {columns.map((c) => <TableCell key={c}>{c}</TableCell>)}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {diff.addedRows.map((row, idx) => (
                        <TableRow key={idx} sx={{ bgcolor: 'rgba(34,197,94,0.08)' }}>
                          {columns.map((c) => (
                            <TableCell key={c} sx={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '11.5px' }}>
                              {formatCellValue(row[c])}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Box>
            )}

            {diff.removedRows.length > 0 && (
              <Box>
                <Typography variant="subtitle2" fontWeight={700} color="error.main" gutterBottom>
                  Removed Rows ({diff.removedRows.length})
                </Typography>
                <TableContainer sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        {columns.map((c) => <TableCell key={c}>{c}</TableCell>)}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {diff.removedRows.map((row, idx) => (
                        <TableRow key={idx} sx={{ bgcolor: 'rgba(239,68,68,0.08)' }}>
                          {columns.map((c) => (
                            <TableCell key={c} sx={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '11.5px' }}>
                              {formatCellValue(row[c])}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Box>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
};
