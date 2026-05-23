import { type ButtonHTMLAttributes, forwardRef } from 'react';
type Variant = 'primary' | 'secondary' | 'danger';
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }>(
  function Button({ variant = 'primary', className = '', ...rest }, ref) {
    const styles: Record<Variant, string> = {
      primary: 'bg-blue-600 text-white hover:bg-blue-700',
      secondary: 'border bg-white hover:bg-gray-50',
      danger: 'bg-red-600 text-white hover:bg-red-700',
    };
    return (
      <button
        ref={ref}
        className={`rounded px-3 py-1.5 text-sm disabled:opacity-50 ${styles[variant]} ${className}`}
        {...rest}
      />
    );
  },
);
