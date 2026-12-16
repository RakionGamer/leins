import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

const loginSchema = z.object({
   username: z.string().min(1, 'El usuario es requerido'),
   password: z.string().min(1, 'La contraseña es requerida'),
});

export function useClientLoginForm() {
   const [formError, setFormError] = useState(null);
   const [loading, setLoading] = useState(false);
   const [passwordChangeState, setPasswordChangeState] = useState(null);
   const [newPassword, setNewPassword] = useState('');
   const [confirmPassword, setConfirmPassword] = useState('');

   const { loginAsClient, completeClientPasswordChange } = useAuth();
   const navigate = useNavigate();

   const {
      register,
      handleSubmit,
      formState: { errors },
   } = useForm({
      resolver: zodResolver(loginSchema),
      defaultValues: {
         username: '',
         password: '',
      },
   });

   const onLoginSubmit = async (data) => {
      setFormError(null);
      setLoading(true);
      try {
         const res = await loginAsClient(data);
         if (res?.requiresPasswordChange) {
            setPasswordChangeState({
               changePasswordToken: res.changePasswordToken,
               user: res.user,
            });
            return;
         }
         navigate('/');
      } catch (error) {
         setFormError(error.message || 'Error al iniciar sesión');
      } finally {
         setLoading(false);
      }
   };

   const submitNewPassword = async (e) => {
      e.preventDefault();
      setFormError(null);

      const cleanNew = String(newPassword || '').trim();
      const cleanConfirm = String(confirmPassword || '').trim();

      if (cleanNew.length < 6) {
         setFormError('La nueva contraseña debe tener al menos 6 caracteres');
         return;
      }
      if (cleanNew !== cleanConfirm) {
         setFormError('Las contraseñas no coinciden');
         return;
      }

      setLoading(true);
      try {
         await completeClientPasswordChange({
            changePasswordToken: passwordChangeState.changePasswordToken,
            newPassword: cleanNew,
         });
         navigate('/');
      } catch (error) {
         setFormError(error.message || 'No se pudo actualizar la contraseña');
      } finally {
         setLoading(false);
      }
   };

   const cancelPasswordChange = () => {
      setPasswordChangeState(null);
      setNewPassword('');
      setConfirmPassword('');
      setFormError(null);
   };

   return {
      loading,
      formError,
      register,
      errors,
      submitLogin: handleSubmit(onLoginSubmit),
      passwordChangeState,
      newPassword,
      setNewPassword,
      confirmPassword,
      setConfirmPassword,
      submitNewPassword,
      cancelPasswordChange,
   };
}
