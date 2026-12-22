import React from 'react';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';

interface ErrorBoundaryProps {
  label: string;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error.message || 'Unexpected rendering error' };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <Box data-testid={`error-boundary-${this.props.label}`} sx={{ p: 2, height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Stack spacing={1.5} sx={{ maxWidth: 460 }}>
            <Alert severity="error">
              <Typography variant="subtitle2" fontWeight={700}>
                {this.props.label} encountered an error
              </Typography>
              <Typography variant="caption" sx={{ fontFamily: '"JetBrains Mono", monospace' }}>
                {this.state.errorMessage}
              </Typography>
            </Alert>
            <Button
              variant="outlined"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
            >
              Retry Component
            </Button>
          </Stack>
        </Box>
      );
    }
    return this.props.children;
  }
}
