# backend/exams/serializers.py
from rest_framework import serializers
from accounts.models import MAJOR_CHOICES, department_of_major
from .models import (
    Choice, Exam, ExamAttempt, ExamConfig, Question,
    MAJOR_TARGET_CHOICES, MAX_QUESTIONS_PER_EXAM, MAX_QUESTIONS_PER_SET, SET_NUMBERS,
    count_attempts, in_progress_attempt,
)


def _check_set_capacity(user, category, set_number, major, exclude_pk=None):
    """Hanggang 180 questions bawat set, bawat category (at bawat major), bawat instructor."""
    if user is None or not getattr(user, 'is_authenticated', False):
        return
    qs = Question.objects.filter(created_by=user, category=category, set_number=set_number)
    if category == 'Major':
        qs = qs.filter(major=major)
    if exclude_pk is not None:
        qs = qs.exclude(pk=exclude_pk)
    if qs.count() >= MAX_QUESTIONS_PER_SET:
        where = f'{category}{" (" + major + ")" if category == "Major" and major else ""}'
        raise serializers.ValidationError({
            'set_number': f'{where} Set {set_number} already has {MAX_QUESTIONS_PER_SET} questions '
                          f'(the maximum). Choose another set.'
        })


def _check_major_for_user(major, user):
    """Ang major ay dapat nasa department ng gumagawa (super admin = kahit alin)."""
    if not major:
        raise serializers.ValidationError({'major': 'Select a major for Major questions and exams.'})
    dept = department_of_major(major)
    if user is not None and getattr(user, 'department', None) and dept != user.department:
        raise serializers.ValidationError(
            {'major': f'{major} is not a {user.department} major.'}
        )
    # Instructor na may major: sariling major lang ang puwede niyang gawan ng question/exam
    if (user is not None and getattr(user, 'role', None) == 'instructor'
            and getattr(user, 'major', None) and major != user.major):
        raise serializers.ValidationError(
            {'major': f'You can only manage {user.major} questions and exams.'}
        )
    return dept


class QuestionSerializer(serializers.Serializer):
    """
    Custom serializer: ang shape ng frontend (choices[] + answer index) ay hindi direktang
    tumutugma sa Question/Choice tables, kaya dito nangyayari ang translation.
    """
    id = serializers.IntegerField(read_only=True)
    question = serializers.CharField()
    category = serializers.ChoiceField(choices=['GenEd', 'ProfEd', 'Major'])
    subject = serializers.CharField(required=False, allow_blank=True)
    difficulty = serializers.ChoiceField(choices=['Easy', 'Medium', 'Hard'], required=False, default='Medium')
    # Set 1/2/3 ng category. Default: Set 1 (o ang dati nitong set kapag edit).
    set_number = serializers.ChoiceField(choices=SET_NUMBERS, required=False)
    choices = serializers.ListField(child=serializers.CharField(allow_blank=True), min_length=4, max_length=4)
    answer = serializers.IntegerField(min_value=0, max_value=3)
    explanation = serializers.CharField(required=False, allow_blank=True)
    # Major lang: isa sa mga major ng department (hal. 'Mathematics', 'Automotive Technology').
    major = serializers.ChoiceField(
        choices=MAJOR_CHOICES, required=False, allow_null=True, allow_blank=True
    )
    # Luma: hindi na ginagamit ng frontend. Hinuhulaan na ito mula sa `major`.
    department = serializers.ChoiceField(
        choices=MAJOR_TARGET_CHOICES, required=False, allow_null=True, allow_blank=True
    )
    # Per-choice explanation, index-aligned sa `choices`.
    choice_explanations = serializers.ListField(
        child=serializers.CharField(allow_blank=True), required=False, min_length=4, max_length=4
    )

    def validate(self, attrs):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        category = attrs.get('category') or (self.instance.category if self.instance else None)

        if category == 'Major':
            major = attrs.get('major') or (self.instance.major if self.instance else None)
            attrs['major'] = major
            attrs['department'] = _check_major_for_user(major, user)
        else:
            attrs['major'] = None
            attrs['department'] = None

        set_number = attrs.get('set_number') or (self.instance.set_number if self.instance else 1)
        attrs['set_number'] = set_number
        unchanged = (
            self.instance is not None
            and self.instance.category == category
            and self.instance.set_number == set_number
            and (category != 'Major' or self.instance.major == attrs['major'])
        )
        if not unchanged:
            _check_set_capacity(
                user, category, set_number, attrs['major'],
                exclude_pk=self.instance.pk if self.instance else None,
            )
        return attrs

    def to_representation(self, instance):
        choice_objs = list(instance.choices.all())
        return {
            'id': instance.id,
            'question': instance.text,
            'category': instance.category,
            'set_number': instance.set_number,
            'subject': instance.subject,
            'difficulty': instance.difficulty,
            'choices': [c.text for c in choice_objs],
            'answer': next((i for i, c in enumerate(choice_objs) if c.is_correct), 0),
            'explanation': instance.explanation,
            'department': instance.department,
            'major': instance.major,
            'choice_explanations': [c.explanation for c in choice_objs],
            # Sino ang nag-upload/gumawa ng question (instructor). Display lang.
            'createdBy': instance.created_by.name if instance.created_by else 'Unknown',
        }

    def create(self, validated_data):
        user = self.context['request'].user
        choices = validated_data.pop('choices')
        answer = validated_data.pop('answer')
        choice_explanations = validated_data.pop('choice_explanations', ['', '', '', ''])

        question = Question.objects.create(
            text=validated_data['question'],
            category=validated_data['category'],
            subject=validated_data.get('subject', ''),
            difficulty=validated_data.get('difficulty', 'Medium'),
            explanation=validated_data.get('explanation', ''),
            set_number=validated_data.get('set_number') or 1,
            created_by=user,
            major=validated_data.get('major'),
            department=validated_data.get('department'),
        )
        for i, choice_text in enumerate(choices):
            Choice.objects.create(
                question=question,
                text=choice_text,
                is_correct=(i == answer),
                explanation=choice_explanations[i] if i < len(choice_explanations) else '',
            )
        return question

    def update(self, instance, validated_data):
        instance.text = validated_data.get('question', instance.text)
        instance.category = validated_data.get('category', instance.category)
        instance.subject = validated_data.get('subject', instance.subject)
        instance.difficulty = validated_data.get('difficulty', instance.difficulty)
        instance.explanation = validated_data.get('explanation', instance.explanation)
        instance.set_number = validated_data.get('set_number') or instance.set_number

        # validate() ang nag-aayos ng major/department ayon sa category
        instance.major = validated_data.get('major')
        instance.department = validated_data.get('department')
        instance.save()

        if 'choices' in validated_data:
            instance.choices.all().delete()
            answer = validated_data.get('answer', 0)
            choice_explanations = validated_data.get('choice_explanations', ['', '', '', ''])
            for i, choice_text in enumerate(validated_data['choices']):
                Choice.objects.create(
                    question=instance,
                    text=choice_text,
                    is_correct=(i == answer),
                    explanation=choice_explanations[i] if i < len(choice_explanations) else '',
                )
        return instance


class ExamSerializer(serializers.ModelSerializer):
    questions = QuestionSerializer(many=True, read_only=True)
    question_ids = serializers.PrimaryKeyRelatedField(
        source='questions', many=True, queryset=Question.objects.all(),
        write_only=True, required=False,
    )
    major = serializers.ChoiceField(
        choices=MAJOR_CHOICES, required=False, allow_null=True, allow_blank=True
    )
    attempts_used = serializers.SerializerMethodField()
    attempt_in_progress = serializers.SerializerMethodField()
    createdBy = serializers.SerializerMethodField()
    # Student lang (galing sa ExamListCreateView): naka-lock kapag hindi pa tapos
    # ang mas naunang set ng LAHAT ng category (Set 1 ng lahat bago ang Set 2, atbp.)
    sequence_locked = serializers.SerializerMethodField()
    sequence_reason = serializers.SerializerMethodField()
    # Ilang set ang mayroon ang kategorya nito (para sa "Set 1 of 3" display)
    set_count = serializers.SerializerMethodField()

    # Ang talagang gagamiting Exam Settings (per-exam o global kapag walang naka-set)
    settings = serializers.SerializerMethodField()

    def get_settings(self, obj):
        if 'exam_config' not in self.context:
            self.context['exam_config'] = ExamConfig.load()
        return obj.effective_settings(self.context['exam_config'])

    def _plan_entry(self, obj):
        return (self.context.get('exam_plan') or {}).get(obj.id)

    def get_sequence_locked(self, obj):
        entry = self._plan_entry(obj)
        return bool(entry and entry['locked'])

    def get_sequence_reason(self, obj):
        entry = self._plan_entry(obj)
        return entry['locked_reason'] if entry else ''

    def get_set_count(self, obj):
        entry = self._plan_entry(obj)
        return entry['set_count'] if entry else 1

    def get_attempt_in_progress(self, obj):
        # Student lang: may naka-save (save & resume) na hindi pa tapos na attempt
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        if not user or getattr(user, 'role', None) != 'user':
            return None
        return in_progress_attempt(user, obj) is not None

    def get_createdBy(self, obj):
        # Sino ang gumawa ng exam (instructor). Read-only — display lang.
        return obj.created_by.name if obj.created_by else 'Unknown'

    def get_attempts_used(self, obj):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        if not user or getattr(user, 'role', None) != 'user':
            return None
        return count_attempts(user, obj)

    # Hinuhulaan mula sa major; read lang para sa frontend.
    department = serializers.ChoiceField(
        choices=MAJOR_TARGET_CHOICES, required=False, allow_null=True, allow_blank=True
    )

    class Meta:
        model = Exam
        fields = [
            'id', 'title', 'description', 'category', 'set_number', 'status',
            'duration_minutes', 'passing_score', 'is_active',
            'questions', 'question_ids', 'major', 'department', 'created_at', 'attempts_used',
            'attempt_in_progress', 'createdBy', 'sequence_locked', 'sequence_reason',
            'set_count',
            'shuffle_questions', 'shuffle_options', 'show_results', 'allow_review', 'settings',
        ]

    def validate(self, attrs):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        category = attrs.get('category') or (self.instance.category if self.instance else 'GenEd')

        if category == 'Major':
            major = attrs.get('major') or (self.instance.major if self.instance else None)
            attrs['major'] = major
            attrs['department'] = _check_major_for_user(major, user)
        else:
            attrs['major'] = None
            attrs['department'] = None

        selected = attrs.get('questions')
        if selected is not None and len(selected) > MAX_QUESTIONS_PER_EXAM:
            raise serializers.ValidationError({
                'question_ids': f'An exam can have at most {MAX_QUESTIONS_PER_EXAM} questions '
                                f'(you selected {len(selected)}).'
            })

        # Ang questions ng exam ay dapat galing sa parehong set
        set_number = attrs.get('set_number') or (self.instance.set_number if self.instance else 1)
        if selected is None and self.instance is not None and 'set_number' in attrs:
            selected = list(self.instance.questions.all())
        if selected:
            wrong = [q for q in selected if q.set_number != set_number]
            if wrong:
                raise serializers.ValidationError({
                    'question_ids': f'{len(wrong)} selected question(s) are not in Set {set_number}. '
                                    f'Only Set {set_number} questions can be added to this exam.'
                })
        return attrs


class ExamAttemptSerializer(serializers.ModelSerializer):
    # Galing sa Exam Settings ng exam (o global Exam Config): puwede bang makita ang
    # explanations, at ang resulta agad pagkatapos mag-submit.
    allow_review = serializers.SerializerMethodField()
    show_results = serializers.SerializerMethodField()
    # Set (1/2/3) ng exam na pinagkunan ng attempt — para maipakita sa student
    # (hal. sa Overall GWA) kung Set 1, Set 2 o Set 3 ang base ng score.
    # None kapag na-delete na ang exam o lumang attempt na walang exam.
    set_number = serializers.SerializerMethodField()

    def get_set_number(self, obj):
        exam = obj.exam if obj.exam_id else None
        return exam.set_number if exam is not None else None

    def _settings(self, obj):
        cache = self.context.setdefault('_attempt_settings', {})
        key = obj.exam_id
        if key not in cache:
            config = ExamConfig.load()
            cache[key] = obj.exam.effective_settings(config) if obj.exam_id and obj.exam else {
                'allow_review': config.allowReview, 'show_results': config.showResults,
            }
        return cache[key]

    def get_allow_review(self, obj):
        return bool(self._settings(obj)['allow_review'])

    def get_show_results(self, obj):
        return bool(self._settings(obj)['show_results'])

    class Meta:
        model = ExamAttempt
        fields = [
            'id', 'user', 'exam', 'exam_type', 'category', 'set_number', 'label',
            'score', 'total', 'percentage', 'passed',
            'time_taken_seconds', 'auto_submit', 'subject_breakdown', 'detail', 'created_at',
            'allow_review', 'show_results',
        ]
        read_only_fields = ['id', 'user', 'created_at']


class ExamConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = ExamConfig
        fields = [
            'genEd', 'profEd', 'major',
            'autoSubmit', 'showResults', 'allowReview',
            'shuffleQuestions', 'maxAttempts',
            'updated_at',
        ]
        read_only_fields = ['updated_at']