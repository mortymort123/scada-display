import { forwardRef, InputHTMLAttributes } from 'react';
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className = '', ...rest }, ref) {
    return (
      <input
        ref={ref}
        className={`w-full rounded border px-2 py-1 text-sm ${className}`}
        {...rest}
      />
    );
  },
);
