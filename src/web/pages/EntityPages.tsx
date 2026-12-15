import React from 'react';
import { useParams } from 'react-router-dom';
import { EntityList } from '../components/EntityList';
import { EntityForm } from '../components/EntityForm';
import { RecordView } from '../components/RecordView';

export function EntityListPage() {
  const { entity = 'mortgage_cases' } = useParams();
  return <EntityList entity={entity} />;
}

export function EntityFormPage() {
  const { entity = 'mortgage_cases', id } = useParams();
  return <EntityForm entity={entity} id={id} />;
}

export function EntityRecordPage() {
  const { entity = 'mortgage_cases', id = '' } = useParams();
  return <RecordView entity={entity} id={id} />;
}
