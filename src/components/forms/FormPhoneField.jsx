import { Phone } from 'lucide-react';
import { formatNumberInput } from '../../utils/phone';
import { FormTextField } from './FormTextField';

export function FormPhoneField({
  international = false,
  showCountryCode = !international,
  icon = <Phone />,
  autoComplete = 'tel-national',
  placeholder = '123-456-7890',
  // hint = 'Enter 10 digits. Country code +1 is added automatically.',
  ...props
}) {
  return (
    <FormTextField
      {...props}
      type="tel"
      inputMode="tel"
      autoComplete={autoComplete}
      placeholder={placeholder}
      icon={icon}
      prefix={showCountryCode ? '+1' : undefined}
      // hint={hint}
      formatValue={formatNumberInput}
    />
  );
}
