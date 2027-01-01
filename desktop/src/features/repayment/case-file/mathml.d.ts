export type MathmlProps = React.HTMLAttributes<MathMLElement> & {
  display?: 'block' | 'inline'
}

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      math: React.DetailedHTMLProps<MathmlProps, MathMLElement>
      mfrac: React.DetailedHTMLProps<MathmlProps, MathMLElement>
      mo: React.DetailedHTMLProps<MathmlProps, MathMLElement>
      mrow: React.DetailedHTMLProps<MathmlProps, MathMLElement>
      mtext: React.DetailedHTMLProps<MathmlProps, MathMLElement>
    }
  }
}
