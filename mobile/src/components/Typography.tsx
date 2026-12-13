import React from 'react';
import {
  Text as NativeText,
  TextInput as NativeTextInput,
  type TextProps,
  type TextInputProps,
} from 'react-native';
import { APP_FONT } from '../theme';

const defaultStyle = { fontFamily: APP_FONT };

export type Text = React.ComponentRef<typeof NativeText>;
export const Text = React.forwardRef<Text, TextProps>(function Text(
  { style, ...props }, ref,
) {
  return <NativeText {...props} ref={ref} style={[defaultStyle, style]} />;
});

export type TextInput = React.ComponentRef<typeof NativeTextInput>;
export const TextInput = React.forwardRef<TextInput, TextInputProps>(function TextInput(
  { style, ...props }, ref,
) {
  return <NativeTextInput {...props} ref={ref} style={[defaultStyle, style]} />;
});
